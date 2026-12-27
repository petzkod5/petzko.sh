import { ShaderChunk, Vector3, type MeshStandardMaterial, type Texture } from 'three'
import scene from './scene.json'

/** scene.json is written in Blender's axes, Z up; three.js is Y up. */
export const fromBlender = ([x, y, z]: number[]) => new Vector3(x, z, -y)

/** Unit vector towards an azimuth (from +X, anticlockwise from above) and elevation in degrees. */
export function direction({ azimuth, elevation }: { azimuth: number; elevation: number }) {
  const [a, e] = [(azimuth * Math.PI) / 180, (elevation * Math.PI) / 180]
  return fromBlender([Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)])
}

const float = (n: number) => n.toFixed(5)
const vec3 = (v: Vector3) => `vec3(${v.toArray().map(float).join(', ')})`

const { window: opening, room, probe } = scene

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
  float blur = 0.004 + 0.022 * max(distance, 0.0);
  vec3 hit = point + towards * distance;
  float y = -hit.z, z = hit.y;
  float light = band(y, ${float(opening.y[0] + opening.frame)}, ${float(opening.y[1] - opening.frame)}, blur)
    * band(z, ${float(opening.z[0] + opening.frame)}, ${float(opening.z[1] - opening.frame)}, blur);
  ${opening.posts.map((post) => cross('y', post)).join('\n  ')}
  ${opening.bars.map((bar) => cross('z', bar)).join('\n  ')}
  return light;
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
  material.onBeforeCompile = (shader) => {
    let vertex = shader.vertexShader
    vertex = patch(
      vertex,
      '#include <project_vertex>',
      '#include <project_vertex>\nvRoomPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    )
    vertex = patch(vertex, '#include <normal_pars_vertex>', centroid('normal_pars_vertex', 'vec3 vNormal'))

    const sun = patch(
      ShaderChunk.lights_fragment_begin,
      'getDirectionalLightInfo( directionalLight, directLight );',
      `getDirectionalLightInfo( directionalLight, directLight );
       directLight.color *= throughWindow(vRoomPosition, transformDirectionByInverseViewMatrix(directLight.direction, viewMatrix));`,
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
      // The panorama can't see into corners, so use the lightmap to dim reflections there.
      indirect = patch(
        indirect,
        'radiance += iblRadiance;',
        `float open = saturate(dot(lightMapIrradiance, vec3(0.2126, 0.7152, 0.0722)) / 0.6);
         radiance += iblRadiance * mix(open, 1.0, 0.6 * smoothstep(0.35, 0.0, material.roughness));`,
      )
    }

    let fragment = shader.fragmentShader
    fragment = patch(fragment, '#include <envmap_physical_pars_fragment>', REFLECT + reflections)
    fragment = patch(fragment, '#include <lights_fragment_begin>', sun)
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
