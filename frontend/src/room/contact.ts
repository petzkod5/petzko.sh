import {
  Box3,
  HalfFloatType,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  DoubleSide,
  OrthographicCamera,
  RedFormat,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { ShaderPass } from 'postprocessing'
import { live, LOOSE } from './lighting'
import scene from './scene.json'

/** Things higher than this shade the desk, not the floor. */
const HEIGHT = scene.desk.top
/** How far around them their shade is worth drawing, in metres. */
const REACH = 0.5

/** How thick things are taken to be, since the height map only knows their undersides. */
const THICK = 0.06

// How much of the light from above each spot of the floor loses. It looks around in a circle, a
// slice at a time, and walks outwards through the height map. Up to a height h at a distance r,
// a slice holds h2 / (h2 + r2) of its light, which gives the share that each underside hides, and
// each side where something begins.
const fragmentShader = /* glsl */ `
uniform sampler2D heights;
uniform float perMetre;
varying vec2 vUv;
float share(float h, float r) { return h * h / (h * h + r * r); }
void main() {
  const int SLICES = 32, STEPS = 10;
  float left = 0.0;
  for (int i = 0; i < SLICES; i++) {
    float angle = 6.2832 * float(i) / float(SLICES);
    vec2 way = vec2(cos(angle), sin(angle));
    float slice = 1.0;
    bool open = true;
    for (int j = 0; j < STEPS; j++) {
      vec2 r = vec2(j, j + 1) / float(STEPS);
      r *= r * ${REACH};
      float close = textureLod(heights, vUv + perMetre * 0.5 * (r.x + r.y) * way, 0.0).r;
      if (close > 0.0) {
        float low = ${HEIGHT} * (1.0 - close) + 0.001, high = low + ${THICK};
        slice -= share(low, r.x) - share(low, r.y);
        if (open) slice -= share(high, r.x) - share(low, r.x);
      }
      open = close <= 0.0;
    }
    left += max(slice, 0.0) / float(SLICES);
  }
  // Deeper than that, because the light it leaves has also bounced off a darker floor.
  gl_FragColor = vec4(vec3(pow(left, 2.8)), 1.0);
}
`

/**
 * Soft shade on the floor under whatever can move, in place of the shadow that the lightmaps
 * leave out. It is only redrawn when something has moved.
 */
export class ContactShade {
  private loose: Mesh[] = []
  private placed: Matrix4[] = []
  // The camera looks up through the floor, so what it sees first is the underside of everything.
  private camera = new OrthographicCamera()
  private underside = new MeshDepthMaterial({ side: DoubleSide })
  private heights = new WebGLRenderTarget(256, 256, { format: RedFormat, type: HalfFloatType })
  private shade = new WebGLRenderTarget(192, 192, { format: RedFormat, depthBuffer: false })
  pass = new ShaderPass(
    new ShaderMaterial({
      uniforms: { heights: { value: this.heights.texture }, perMetre: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    }),
  )

  constructor(private world: Scene) {
    this.camera.layers.set(LOOSE)
    this.camera.up.set(0, 0, 1)
  }

  /** Whether anything loose has moved, come or gone since the last call. */
  moved() {
    const loose: Mesh[] = []
    this.world.updateMatrixWorld()
    this.world.traverseVisible((node) => {
      if (!(node instanceof Mesh) || !node.layers.isEnabled(LOOSE)) return
      if (node.castShadow) loose.push(node)
      else node.layers.disable(LOOSE)
    })
    const still = loose.length === this.loose.length
      && loose.every((mesh, i) => mesh === this.loose[i] && mesh.matrixWorld.equals(this.placed[i]))
    this.loose = loose
    if (!still) this.placed = loose.map((mesh) => mesh.matrixWorld.clone())
    return !still
  }

  render(gl: WebGLRenderer) {
    const bounds = new Box3()
    for (const mesh of this.loose) {
      const box = new Box3().setFromObject(mesh)
      if (box.min.y < HEIGHT) bounds.union(box)
    }
    if (bounds.isEmpty()) {
      live.contactArea.value.set(0, 0, 0, 0)
      return
    }
    const middle = bounds.getCenter(new Vector3())
    const size = bounds.getSize(new Vector3())
    const width = Math.max(size.x, size.z) + 2 * REACH
    // On a rug, they stand a little above the floor. Measured from there, their feet would hover.
    const ground = bounds.min.y < 0.02 ? bounds.min.y : 0

    const { camera, world } = this
    camera.left = camera.bottom = -width / 2
    camera.right = camera.top = width / 2
    camera.near = 0
    camera.far = HEIGHT
    camera.position.set(middle.x, ground, middle.z)
    camera.lookAt(middle.x, 1, middle.z)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()

    world.overrideMaterial = this.underside
    gl.setRenderTarget(this.heights)
    gl.clear()
    gl.render(world, camera)
    world.overrideMaterial = null

    const { uniforms } = this.pass.fullscreenMaterial as ShaderMaterial
    uniforms.perMetre.value = 1 / width
    this.pass.render(gl, null, this.shade)
    gl.setRenderTarget(null)
    live.contactMap.value = this.shade.texture
    live.contactArea.value.set(middle.x, middle.z, 1 / width, 0)
  }

  dispose() {
    live.contactMap.value = null
    live.contactArea.value.set(0, 0, 0, 0)
    this.underside.dispose()
    this.heights.dispose()
    this.shade.dispose()
    this.pass.dispose()
  }
}
