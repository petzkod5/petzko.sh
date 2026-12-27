import { DoubleSide, ShaderChunk, Vector3, Vector4, type MeshStandardMaterial, type Texture } from 'three'
import crt from './crt.json'
import scene from './scene.json'

/** scene.json is written in Blender's axes, Z up; three.js is Y up. */
export const fromBlender = ([x, y, z]: number[]) => new Vector3(x, z, -y)

/** Unit vector towards an azimuth (from +X, anticlockwise from above) and elevation in degrees. */
export function direction({ azimuth, elevation }: { azimuth: number; elevation: number }) {
  const [a, e] = [(azimuth * Math.PI) / 180, (elevation * Math.PI) / 180]
  return fromBlender([Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)])
}

/** The layer of everything that can move, and so has no shadow in the lightmaps. */
export const LOOSE = 1

const float = (n: number) => n.toFixed(5)
const vec3 = (v: Vector3) => `vec3(${v.toArray().map(float).join(', ')})`

const { window: opening, room, probe, screen, desk } = scene

/** Where the sun's shadow map looks: along the middle of the beam that comes through the window. */
export const beam = (() => {
  const towards = direction(scene.sun)
  const middle = ([low, high]: number[]) => (low + high) / 2
  const right = new Vector3(0, 1, 0).cross(towards).normalize()
  return {
    towards,
    right,
    up: towards.clone().cross(right),
    /** The middle of the window. */
    from: fromBlender([room.max[0], middle(opening.y), middle(opening.z)]),
    width: 2.1,
    height: 1.5,
    /** Metres into the room. The window itself is left out: throughWindow sees to its shadow. */
    near: 0.3,
    far: 4.6,
  }
})()

/** What every material reads and only the room changes. */
export const live = {
  /** The light that the computer's glass gives off, linear. Black when it is off. */
  screenGlow: { value: new Vector3() },
  /** How often each spot looks for the edge of a sun shadow. Fewer leave it grainy. */
  shadowSamples: { value: 16 },
  /** How much of the room's light reaches the floor under things that move; see contact.ts. */
  contactMap: { value: null as Texture | null },
  /** The middle (x, z) of the floor that map covers, and one over its width: 0 without a map. */
  contactArea: { value: new Vector4() },
}

/**
 * GLSL: `float throughWindow(vec3 point, vec3 towards)`, how much of the light from a distant
 * source reaches a point past the window's frame and posts. Edges blur with distance from the
 * window, the way sunlight does after a sheer curtain. A shadow map would need far more
 * resolution for that, and leaks light where walls meet.
 */
export const THROUGH_WINDOW = /* glsl */ `
float band(float x, float low, float high, float blur) {
  return smoothstep(low - blur, low + blur, x) - smoothstep(high - blur, high + blur, x);
}
float throughWindow(vec3 point, vec3 towards) {
  if (towards.x <= 0.0) return 0.0;
  float distance = (${float(room.max[0] + 0.13)} - point.x) / towards.x;
  float blur = 0.004 + 0.013 * max(distance, 0.0);
  vec3 hit = point + towards * distance;
  float y = -hit.z, z = hit.y;
  float light = band(y, ${float(opening.y[0] + opening.frame)}, ${float(opening.y[1] - opening.frame)}, blur)
    * band(z, ${float(opening.z[0] + opening.frame)}, ${float(opening.z[1] - opening.frame)}, blur);
  ${opening.posts.map((post) => cross('y', post)).join('\n  ')}
  ${opening.bars.map((bar) => cross('z', bar)).join('\n  ')}
  return light;
}
`

// Shadows blur with the distance to whatever casts them, by as much as the window's edges do. Each
// sample is compared with the plane of the surface, or in sun this low flat things shade themselves.
const SOFT_SHADOW = /* glsl */ `
uniform int shadowSamples;
vec2 spoke(int i, float turn) {
  float angle = turn + 2.4 * float(i);
  return vec2(cos(angle), sin(angle));
}
float softShadow(sampler2D map, vec3 at, vec3 normal) {
  if (any(lessThan(at, vec3(0.0))) || any(greaterThan(at, vec3(1.0)))) return 1.0;
  const vec3 size = vec3(${[beam.width, beam.height, beam.far - beam.near].map(float).join(', ')});
  float facing = dot(normal, ${vec3(beam.towards)});
  vec2 slope = vec2(dot(normal, ${vec3(beam.right)}), dot(normal, ${vec3(beam.up)})) * size.xy
    / (size.z * (facing < 0.0 ? min(facing, -0.06) : max(facing, 0.06)));
  float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  // Within one pixel of the map, a slanted surface already differs by this much.
  at.z -= 0.0005 + 0.75 * dot(abs(slope), 1.0 / vec2(textureSize(map, 0)));
  float found = 0.0, depth = 0.0;
  int search = shadowSamples / 2;
  for (int i = 0; i < search; i++) {
    // Closest together in the middle: most shadows blur much less than the widest ones.
    vec2 off = pow(float(i) / float(search - 1), 1.5) * spoke(i, turn) * 0.06 / size.xy;
    float hit = textureLod(map, at.xy + off, 0.0).r - dot(slope, off);
    if (hit < at.z) { found += 1.0; depth += hit; }
  }
  if (found == 0.0) return 1.0;
  vec2 blur = (0.004 + 0.013 * size.z * (at.z - depth / found)) / size.xy;
  float light = 0.0;
  for (int i = 0; i < shadowSamples; i++) {
    vec2 off = sqrt((float(i) + 0.5) / float(shadowSamples)) * spoke(i, turn) * blur;
    light += step(at.z, textureLod(map, at.xy + off, 0.0).r - dot(slope, off));
  }
  return light / float(shadowSamples);
}
`

// The computer's glass is a glowing panel: it lights surfaces, and shows in the shiny ones.
const SCREEN_LIGHT = (() => {
  const tilt = (crt.tilt * Math.PI) / 180
  const facing = vec3(fromBlender([0, -Math.cos(tilt), Math.sin(tilt)]))
  const up = vec3(fromBlender([0, Math.sin(tilt), Math.cos(tilt)]))
  const at = vec3(fromBlender(crt.center))
  const [w, h] = crt.picture
  const deskFront = vec3(fromBlender([crt.center[0], desk.y[0] + 0.12, desk.top]))
  return /* glsl */ `
uniform vec3 screenGlow;
// How much of a panel's light lands on a surface.
float fromPanel(vec3 point, vec3 normal, vec3 at, vec3 facing, float area) {
  vec3 to = at - point;
  float square = dot(to, to);
  to /= sqrt(square);
  return area * max(dot(normal, to), 0.0) * max(-dot(facing, to), 0.0) / (PI * square + area);
}
// The desk keeps the light from the floor below it.
float pastDesk(vec3 point) {
  float t = (${float(desk.top)} - point.y) / (${float(crt.center[2])} - point.y);
  if (t <= 0.02 || t >= 1.0) return 1.0; // the desk itself is lit
  vec3 hit = mix(point, ${at}, t);
  float blur = 0.01 + 0.2 * t;
  return 1.0 - band(hit.x, ${desk.x.map(float).join(', ')}, blur) * band(-hit.z, ${desk.y.map(float).join(', ')}, blur);
}
void addScreenLight(vec3 point, vec3 normal, vec3 ray, float roughness, inout vec3 irradiance, inout vec3 radiance) {
  float open = pastDesk(point);
  float light = open * fromPanel(point, normal, ${at}, ${facing}, ${float(w * h)});
  // The wall behind only gets what the desk in front of the glass passes on.
  light += ${float(screen.bounce)} * fromPanel(point, normal, ${deskFront}, vec3(0.0, 1.0, 0.0), 0.1);
  irradiance += PI * screenGlow * light;
  float along = dot(ray, ${facing});
  float reach = dot(${at} - point, ${facing}) / along;
  if (along >= 0.0 || reach <= 0.0) return;
  vec3 hit = point + ray * reach - ${at};
  float spread = 0.02 + 1.3 * roughness * roughness;
  float blur = 0.004 + reach * spread;
  // The nearer a ray runs alongside the glass, the more of what a rough surface gathers misses it.
  radiance += screenGlow * open * smoothstep(0.0, spread, -along) * band(hit.x, ${float(-w / 2)}, ${float(w / 2)}, blur)
    * band(dot(hit, ${up}), ${float(-h / 2)}, ${float(h / 2)}, blur);
}
`
})()

const CONTACT = /* glsl */ `
uniform sampler2D contactMap;
uniform vec4 contactArea;
float contact(vec3 point) {
  if (contactArea.z == 0.0 || point.y > 0.05) return 1.0;
  vec2 at = (point.xz - contactArea.xy) * contactArea.z + 0.5;
  return any(greaterThan(abs(at - 0.5), vec2(0.5))) ? 1.0 : textureLod(contactMap, at, 0.0).r;
}
`

function cross(axis: string, { at, width }: { at: number; width: number }) {
  return `light *= 1.0 - band(${axis}, ${float(at - width / 2)}, ${float(at + width / 2)}, blur);`
}

// Reflections come from one panorama of the room, taken at the probe. Aim each one at the spot
// on the walls that it would really hit, or the window would reflect in the wrong place.
const REFLECT = /* glsl */ `
vec3 aimAtWalls(vec3 ray) {
  vec3 low = ${vec3(new Vector3(room.min[0], room.min[2], -room.max[1]))};
  vec3 high = ${vec3(new Vector3(room.max[0], room.max[2], -room.min[1]))};
  vec3 from = clamp(vRoomPosition, low + 0.001, high - 0.001);
  vec3 reach = (mix(low, high, step(0.0, ray)) - from) / ray;
  return from + ray * min(min(reach.x, reach.y), reach.z) - ${vec3(fromBlender(probe.position))};
}
`

/** Swap text in a three.js shader, failing loudly if an upgrade has changed it. */
function patch(source: string, from: string, to: string) {
  if (!source.includes(from)) throw new Error(`three.js shader no longer contains: ${from}`)
  return source.replace(from, to)
}

/**
 * Interpolate inside the triangle only. Rounded edges are thinner than a pixel from a distance;
 * reading past them turns their highlights into dotted lines.
 */
const centroid = (chunk: keyof typeof ShaderChunk, variable: string) =>
  patch(ShaderChunk[chunk], `varying ${variable};`, `centroid varying ${variable};`)

/**
 * Light a material the way the room was baked: the sun only through the window, reflections from
 * the room itself, and, with a lightmap, all other light from that.
 */
export function lightMaterial(material: MeshStandardMaterial, lightMap?: Texture, range = 1) {
  if (lightMap) {
    material.lightMap = lightMap
    material.lightMapIntensity = Math.PI * range
  }
  // three.js draws the far side of things into shadow maps, which loses whatever hangs on a wall.
  material.shadowSide = DoubleSide
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, live)
    let vertex = shader.vertexShader
    vertex = patch(
      vertex,
      '#include <project_vertex>',
      '#include <project_vertex>\nvRoomPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    )
    vertex = patch(vertex, '#include <normal_pars_vertex>', centroid('normal_pars_vertex', 'vec3 vNormal'))

    let sun = patch(
      ShaderChunk.lights_fragment_begin,
      'getDirectionalLightInfo( directionalLight, directLight );',
      `getDirectionalLightInfo( directionalLight, directLight );
       float sunlight = throughWindow(vRoomPosition, ${vec3(beam.towards)});
       directLight.color *= sunlight;
       directLight.visible = sunlight > 0.0;`,
    )
    sun = patch(
      sun,
      'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )',
      'softShadow( directionalShadowMap[ i ], vDirectionalShadowCoord[ i ].xyz, transformDirectionByInverseViewMatrix( nonPerturbedNormal, viewMatrix ) )',
    )
    const reflections = patch(
      ShaderChunk.envmap_physical_pars_fragment,
      'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
      `reflectVec = normalize(aimAtWalls(transformDirectionByInverseViewMatrix( reflectVec, viewMatrix )));`,
    )
    let indirect = ShaderChunk.lights_fragment_maps
    if (lightMap) {
      // The lightmap already holds this light; three.js would add the panorama's on top.
      indirect = patch(indirect, 'iblIrradiance += getIBLIrradiance( geometryNormal );', '')
      indirect = patch(indirect, 'irradiance += lightMapIrradiance;', 'irradiance += lightMapIrradiance * contact(vRoomPosition);')
      // The panorama can't see into corners, so use the lightmap to dim reflections there.
      indirect = patch(
        indirect,
        'radiance += iblRadiance;',
        `float open = saturate(dot(lightMapIrradiance, vec3(0.2126, 0.7152, 0.0722)) / 0.6);
         radiance += iblRadiance * mix(open, 1.0, 0.6 * smoothstep(0.35, 0.0, material.roughness));`,
      )
    }
    indirect += /* glsl */ `
      if (screenGlow.r + screenGlow.g + screenGlow.b > 0.0) addScreenLight(
        vRoomPosition, transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix),
        transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, geometryNormal), viewMatrix),
        material.roughness, irradiance, radiance);`

    let fragment = shader.fragmentShader
    fragment = patch(fragment, '#include <envmap_physical_pars_fragment>', REFLECT + reflections)
    fragment = patch(fragment, '#include <lights_fragment_begin>', sun)
    fragment = patch(fragment, 'void main() {', `${SOFT_SHADOW}${SCREEN_LIGHT}${CONTACT}void main() {`)
    fragment = patch(fragment, '#include <lights_fragment_maps>', indirect)
    fragment = patch(fragment, '#include <normal_pars_fragment>', centroid('normal_pars_fragment', 'vec3 vNormal'))
    if (lightMap) {
      vertex = patch(vertex, '#include <uv_pars_vertex>', centroid('uv_pars_vertex', 'vec2 vLightMapUv'))
      fragment = patch(fragment, '#include <uv_pars_fragment>', centroid('uv_pars_fragment', 'vec2 vLightMapUv'))
    }
    shader.vertexShader = `varying vec3 vRoomPosition;\n${vertex}`
    shader.fragmentShader = `varying vec3 vRoomPosition;\n${THROUGH_WINDOW}${fragment}`
  }
  material.customProgramCacheKey = () => `room:${lightMap ? 'baked' : 'live'}`
}
