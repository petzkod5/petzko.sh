import {
  BufferAttribute,
  BufferGeometry,
  DepthTexture,
  HalfFloatType,
  Mesh,
  NearestFilter,
  RGFormat,
  ShaderMaterial,
  Uniform,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  Scene,
  type Object3D,
  type PerspectiveCamera,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { BlendFunction, BloomEffect, Effect, EffectComposer, EffectPass, Pass, RenderPass, ShaderPass } from 'postprocessing'
import { ContactShade } from './contact'
import { beam, live } from './lighting'
import type { Quality } from './quality'
import scene from './scene.json'

const { window: opening, room, grade } = scene
const float = (n: number) => n.toFixed(5)
const vec3 = (numbers: number[]) => `vec3(${numbers.map(float).join(', ')})`

// Every edge between glass and frame that the sun passes: where it is, and whether glass starts (1)
// or ends (-1) there.
const edges = ([low, high]: number[], bars: { at: number; width: number }[]) => [
  [low + opening.frame, 1],
  ...bars.flatMap(({ at, width }) => [[at - width / 2, -1], [at + width / 2, 1]]),
  [high - opening.frame, -1],
]
const passed = (list: number[][]) =>
  list.map(([at, sign]) => `${sign > 0 ? '+' : '-'} past(x, ${float(at)}, blur)`).join(' ')

/**
 * Haze lit by the sun. Each line of sight is clipped to the beam that comes through the window, so
 * most of the picture costs next to nothing. The rest is cut into a few stretches, and the light
 * along each is worked out exactly instead of sampled, which would leave noise.
 */
const shaftsShader = /* glsl */ `
#include <common>
#include <packing>
uniform sampler2D depth;
uniform vec3 eye;
uniform mat3 rays;
uniform vec2 clip;
uniform int count;
uniform float time;
varying vec2 vUv;
// The integral of a step at an edge, blurred the way throughWindow blurs it.
float past(float x, float edge, float blur) {
  float u = clamp((x - edge) / (2.0 * blur) + 0.5, 0.0, 1.0);
  return max(x - edge - blur, 0.0) + 2.0 * blur * u * u * u * (1.0 - 0.5 * u);
}
float glassY(float x, float blur) { return ${passed(edges(opening.y, opening.posts))}; }
float glassZ(float x, float blur) { return ${passed(edges(opening.z, opening.bars))}; }
const vec3 sun = ${vec3(beam.towards.toArray())};
const float plane = ${float(room.max[0])};
// Where the line from a point to the sun crosses the window's wall.
vec2 across(vec3 point) {
  vec3 hit = point + sun * (plane - point.x) / sun.x;
  return vec2(-hit.z, hit.y);
}
void clipTo(inout vec2 span, float from, float step, float low, float high) {
  float a = (low - from) / step, b = (high - from) / step;
  span = vec2(max(span.x, min(a, b)), min(span.y, max(a, b)));
}
void main() {
  vec3 ray = rays * vec3(vUv * 2.0 - 1.0, 1.0);
  float far = -perspectiveDepthToViewZ(textureLod(depth, vUv, 0.0).r, clip.x, clip.y);
  vec2 span = vec2(clip.x, far);
  vec2 from = across(eye), step = across(eye + ray) - from;
  clipTo(span, from.x, step.x, ${float(opening.y[0])}, ${float(opening.y[1])});
  clipTo(span, from.y, step.y, ${float(opening.z[0])}, ${float(opening.z[1])});
  clipTo(span, eye.x, ray.x, ${float(room.min[0])}, plane - 0.1);
  float light = 0.0;
  if (span.y > span.x) {
    float pace = (span.y - span.x) / float(count);
    // How far a stretch moves across the window. Never quite nothing, to divide by.
    vec2 stride = step * pace;
    stride += vec2(stride.x < 0.0 ? -1e-3 : 1e-3, stride.y < 0.0 ? -1e-3 : 1e-3);
    for (int i = 0; i < count; i++) {
      float middle = span.x + pace * (float(i) + 0.5);
      vec3 point = eye + ray * middle;
      float away = plane - point.x;
      float blur = 0.004 + 0.013 * away / sun.x;
      vec2 low = from + step * middle - 0.5 * stride, high = low + stride;
      float lit = (glassY(high.x, blur) - glassY(low.x, blur)) / stride.x * (glassZ(high.y, blur) - glassZ(low.y, blur)) / stride.y;
      // Uneven haze, slowly on the move. The beam also fades as it goes, since the curtain spreads it.
      vec3 at = point * vec3(2.1, 3.7, 2.9) + time * vec3(0.05, -0.03, 0.04);
      light += lit * exp(-0.5 * away) * (0.7 + 0.3 * sin(at.x + 1.7 * sin(at.y)) * sin(at.z + 1.3 * sin(at.x * 0.7)));
    }
    // Haze scatters mostly forwards, so the beam is brighter towards the window.
    float towards = dot(normalize(ray), sun);
    light *= pace * length(ray) * 0.75 / pow(1.25 - towards, 1.5);
  }
  gl_FragColor = vec4(light, far, 0.0, 1.0);
}
`

const fullscreen = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }'

class ShaftsEffect extends Effect {
  resolution = 0.5
  // Haze, and how far away the picture was behind it.
  private target = new WebGLRenderTarget(1, 1, {
    ...{ format: RGFormat, type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter },
  })
  private size = new Vector2(1, 1)
  march: ShaderPass

  constructor(
    depth: Texture,
    private camera: PerspectiveCamera,
  ) {
    super(
      'Shafts',
      // Blend the nearest samples, but not across the edge of something closer.
      /* glsl */ `
uniform sampler2D haze;
uniform sampler2D behind;
uniform vec3 tint;
uniform vec2 clip;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  outputColor = inputColor;
  if (tint.r == 0.0) return;
  float far = -perspectiveDepthToViewZ(textureLod(behind, uv, 0.0).r, clip.x, clip.y);
  ivec2 last = textureSize(haze, 0) - 1;
  vec2 at = uv * vec2(last + 1) - 0.5;
  vec2 part = fract(at);
  vec2 total = vec2(0.0);
  for (int i = 0; i < 4; i++) {
    ivec2 corner = ivec2(i & 1, i >> 1);
    vec2 near = texelFetch(haze, clamp(ivec2(floor(at)) + corner, ivec2(0), last), 0).rg;
    vec2 share = mix(1.0 - part, part, vec2(corner));
    total += vec2(near.r, 1.0) * (share.x * share.y + 0.001) / (0.02 + abs(near.g - far) / far);
  }
  outputColor.rgb += tint * total.x / total.y;
}`,
      {
        blendFunction: BlendFunction.SRC,
        uniforms: new Map<string, Uniform>([
          ['haze', new Uniform(null)],
          ['behind', new Uniform(depth)],
          ['tint', new Uniform(new Vector3())],
          ['clip', new Uniform(new Vector2())],
        ]),
      },
    )
    this.uniforms.get('haze')!.value = this.target.texture
    this.march = new ShaderPass(
      new ShaderMaterial({
        vertexShader: fullscreen,
        fragmentShader: shaftsShader,
        uniforms: {
          depth: { value: depth },
          eye: { value: new Vector3() },
          rays: { value: [] },
          clip: { value: new Vector2() },
          count: { value: 0 },
          time: { value: 0 },
        },
        depthTest: false,
        depthWrite: false,
      }),
    )
  }

  /** Samples per line of sight; 0 is off. */
  set count(count: number) {
    ;(this.march.fullscreenMaterial as ShaderMaterial).uniforms.count.value = count
    const { color, strength, throughCurtain } = scene.sun
    this.uniforms.get('tint')!.value.fromArray(color).multiplyScalar(count ? strength * throughCurtain * scene.shafts : 0)
  }

  override update(gl: WebGLRenderer, _input: WebGLRenderTarget, delta = 0) {
    const { uniforms } = this.march.fullscreenMaterial as ShaderMaterial
    if (!uniforms.count.value) return
    const { camera } = this
    const { elements } = camera.matrixWorld
    const up = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom
    uniforms.eye.value.setFromMatrixPosition(camera.matrixWorld)
    uniforms.rays.value = [up * camera.aspect, up, -1].flatMap((by, i) => [0, 1, 2].map((j) => elements[i * 4 + j] * by))
    uniforms.clip.value.set(camera.near, camera.far)
    this.uniforms.get('clip')!.value.set(camera.near, camera.far)
    // After a rest the haze carries on from where it was, instead of jumping ahead.
    uniforms.time.value += Math.min(delta, 0.1)
    this.march.render(gl, null, this.target)
  }

  override setSize(width: number, height: number) {
    this.size.set(width, height)
    this.target.setSize(Math.ceil(width * this.resolution), Math.ceil(height * this.resolution))
  }

  setResolution(resolution: number) {
    this.resolution = resolution
    this.setSize(this.size.x, this.size.y)
  }
}

/** The library's bloom, which would still blur the picture while its passes are switched off. */
class Glow extends BloomEffect {
  set on(on: boolean) {
    this.intensity = on ? scene.bloom.strength : 0
  }

  override update(...frame: Parameters<BloomEffect['update']>) {
    if (this.intensity) super.update(...frame)
  }
}

/**
 * From light to picture, the way film does it: AgX, with its contrast and colour adjusted, then
 * separate tints for the shadows and the lights, and blacks that keep a little light. The deepest
 * shades get less contrast and lose their colour, or warm wood in the shade would turn dark red.
 *
 * Alpha says how much of a pixel is room. The rest is a picture whose colours are already final, on
 * the computer's glass right in front of the camera: it gets no haze, no bloom and only a plain
 * curve, which agx.ts takes back.
 */
const gradeShader = /* glsl */ `
#include <tonemapping_pars_fragment>
const mat3 inset = mat3(0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591,
  0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859);
const mat3 outset = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323,
  1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec4 drawn = texture2D(inputBuffer, uv);
  float room = min(drawn.a, 1.0);
  vec2 off = (uv - 0.5) * vec2(min(aspect, 1.0), min(1.0 / aspect, 1.0));
  vec3 color = mix(drawn.rgb, inputColor.rgb, room);
  color *= ${float(scene.exposure)} * (1.0 - room * ${float(grade.vignette)} * smoothstep(0.1, 0.7, length(off)));
  color = log2(max(inset * (LINEAR_SRGB_TO_LINEAR_REC2020 * color), 1e-10));
  color = agxDefaultContrastApprox(clamp((color + 12.47393) / 16.5, 0.0, 1.0));
  const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
  float deep = room * (1.0 - smoothstep(0.0, ${float(grade.deep.below)}, dot(color, luma)));
  color = pow(max(color, 0.0), vec3(mix(${float(grade.contrast)}, ${float(grade.deep.contrast)}, deep)));
  float grey = dot(color, luma);
  color = mix(vec3(grey), color, mix(${float(grade.saturation)}, ${float(grade.deep.saturation)}, deep));
  color *= mix(vec3(1.0), mix(${vec3(grade.shadows)}, ${vec3(grade.lights)}, smoothstep(0.05, 0.7, grey)), room);
  color += room * ${vec3(grade.lift)} * (1.0 - color);
  color = clamp(LINEAR_REC2020_TO_LINEAR_SRGB * pow(max(outset * color, 0.0), vec3(2.2)), 0.0, 1.0);
  // Grain, which also hides the steps in smooth walls.
  float grain = rand(uv + fract(time)) - 0.5;
  outputColor = vec4(max(color + room * grain * ${float(grade.grain)} * sqrt(color), 0.0), 1.0);
}`

/** Everything between the scene and the screen, and the shadows that are redrawn along the way. */
export class RoomEffects {
  private composer: EffectComposer
  private shafts: ShaftsEffect
  private bloom: Glow
  private final: EffectPass
  private contact: ContactShade

  constructor(
    private gl: WebGLRenderer,
    private world: Scene,
    private camera: PerspectiveCamera,
  ) {
    if (!gl.extensions.has('EXT_color_buffer_float') && !gl.extensions.has('EXT_color_buffer_half_float')) {
      throw new Error('This device cannot draw the range of light that the room needs')
    }
    this.contact = new ContactShade(world)
    // The shadow maps stay as they are until something moves.
    gl.shadowMap.autoUpdate = false

    this.composer = new EffectComposer(gl, { frameBufferType: HalfFloatType })
    // The composer's own depth texture would be copied once more for every frame.
    const depth = new DepthTexture(1, 1)
    this.composer.inputBuffer.depthTexture = depth
    this.shafts = new ShaftsEffect(depth, camera)
    this.bloom = new Glow({
      blendFunction: BlendFunction.ADD,
      luminanceThreshold: scene.bloom.from,
      luminanceSmoothing: scene.bloom.from,
      radius: 0.75,
      levels: 7,
    })
    this.bloom.luminancePass.resolution.scale = 0.5
    const film = new Effect('Grade', gradeShader, { blendFunction: BlendFunction.SRC })
    this.final = new EffectPass(camera, this.shafts, this.bloom, film)
    this.composer.addPass(new RenderPass(world, camera))
    this.composer.addPass(this.final)
  }

  set({ shafts, shaftResolution, antialias, bloom, shadowSamples }: Quality) {
    live.shadowSamples.value = shadowSamples
    this.shafts.count = shafts
    this.shafts.setResolution(shaftResolution)
    this.composer.multisampling = antialias
    this.bloom.on = bloom
    // Any setting may also have changed the shadow maps.
    this.gl.shadowMap.needsUpdate = true
  }

  /** Follow the canvas. */
  resize() {
    const { width, height } = this.gl.getSize(new Vector2())
    this.composer.setSize(width, height)
  }

  /** Compile everything, without blocking the page, so that the first frame is on time. */
  async compile() {
    const { gl, composer, bloom, shafts, contact } = this
    // Shaders depend on what they draw to: the canvas, or a texture in linear color.
    const compile = (thing: Object3D) => gl.compileAsync(thing, this.camera)
    // Any shape will do, but one without positions would get a shader of its own.
    const anything = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(9), 3))
    const compilePass = (pass: Pass) => compile(new Mesh(anything, pass.fullscreenMaterial))
    const waiting = [compilePass(this.final)]
    gl.setRenderTarget(composer.inputBuffer)
    waiting.push(compile(this.world), ...[shafts.march, bloom.luminancePass, contact.pass].map(compilePass))
    gl.setRenderTarget(null)
    await Promise.all(waiting)
  }

  render(delta: number) {
    if (this.contact.moved()) {
      this.contact.render(this.gl)
      this.gl.shadowMap.needsUpdate = true
    }
    this.composer.render(delta)
  }

  dispose() {
    this.contact.dispose()
    this.composer.dispose()
  }
}
