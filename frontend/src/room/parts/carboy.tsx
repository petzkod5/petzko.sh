import { useEffect } from 'react'
import { CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, Vector3, type MeshStandardMaterial } from 'three'
import { direction, fromBlender } from '../lighting'
import type { PartProps } from '../Room'
import scene from '../scene.json'

// As in room/modules/carboy/module.py.
const CENTER = fromBlender([1.6, 1.32, 0])
const [RADIUS, FLOOR, LEVEL] = [0.136, 0.006, 0.3]

const vec3 = (v: Vector3) => `vec3(${v.toArray().map((n) => n.toFixed(5)).join(', ')})`
const { room, probe } = scene

/**
 * Looks into the beer. It is a cylinder, so where a ray leaves it takes one line of maths and no
 * extra rendering: the ray bends on its way in and out, which turns the room behind upside down
 * the way a real bottle does, and the beer keeps the blue and green of what comes through. Haze
 * catches sunlight on the way, more of it on the side the sun comes from.
 */
const BEER = /* glsl */ `
const vec3 beerCenter = ${vec3(CENTER)};
const vec3 beerSun = ${vec3(direction(scene.sun))};
const vec3 beerDye = vec3(6.0, 10.6, 30.0);

float beerExit(vec3 point, vec3 ray) {
  vec2 p = point.xz - beerCenter.xz, d = ray.xz;
  float a = max(dot(d, d), 1e-4), b = dot(p, d);
  float side = (-b + sqrt(max(b * b - a * (dot(p, p) - ${(RADIUS * RADIUS).toFixed(6)}), 0.0))) / a;
  float end = ((ray.y > 0.0 ? ${LEVEL.toFixed(3)} : ${FLOOR.toFixed(3)}) - point.y) / (abs(ray.y) < 1e-4 ? 1e-4 : ray.y);
  return min(side, max(end, 0.0));
}

vec3 beerLight(vec3 point, vec3 normal, vec3 baked) {
  vec3 ray = refract(normalize(point - cameraPosition), normal, 1.0 / 1.34);
  float far = beerExit(point, ray);

  vec3 leaves = point + ray * far;
  vec3 wall = normalize(vec3(beerCenter.x - leaves.x, 0.0, beerCenter.z - leaves.z));
  vec3 onward = refract(ray, wall, 1.34);
  if (dot(onward, onward) < 0.5) onward = reflect(ray, wall);
  vec3 low = ${vec3(new Vector3(room.min[0], room.min[2], -room.max[1]))}, high = ${vec3(new Vector3(room.max[0], room.max[2], -room.min[1]))};
  vec3 reach = (mix(low, high, step(0.0, onward)) - clamp(leaves, low + 0.001, high - 0.001)) / onward;
  vec3 seen = leaves + onward * min(min(reach.x, reach.y), reach.z) - ${vec3(fromBlender(probe.position))};
  vec3 light = vec3(0.0);
  #ifdef ENVMAP_TYPE_CUBE_UV
    light = textureCubeUV(envMap, normalize(seen), 0.2).rgb * envMapIntensity * exp(-beerDye * far);
  #endif

  float phase = 0.35 + 0.65 * pow(0.5 + 0.5 * dot(ray, beerSun), 3.0);
  float stride = far / 6.0;
  for (int i = 0; i < 6; i++) {
    float into = (float(i) + 0.5) * stride;
    vec3 at = point + ray * into;
    float lit = beerExit(at, beerSun);
    light += ${vec3(new Vector3().fromArray(scene.sun.color).multiplyScalar(scene.sun.strength * scene.sun.throughCurtain))} * phase * 1.0 * stride
      * exp(-beerDye * (into + lit));
  }
  // Yeast on the bottom.
  float sediment = smoothstep(0.028, 0.016, point.y + 0.002 * sin(40.0 * point.x) );
  return mix(light + baked * vec3(0.05, 0.018, 0.002), baked * vec3(0.42, 0.27, 0.12), sediment);
}
`

const NOISE = /* glsl */ `
float foamHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float foamNoise(vec3 p) {
  vec3 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  vec2 o = vec2(0.0, 1.0);
  return mix(
    mix(mix(foamHash(i), foamHash(i + o.yxx), f.x), mix(foamHash(i + o.xyx), foamHash(i + o.yyx), f.x), f.y),
    mix(mix(foamHash(i + o.xxy), foamHash(i + o.yxy), f.x), mix(foamHash(i + o.xyy), foamHash(i + o.yyy), f.x), f.y), f.z);
}
`

/** Swap text in the shader, failing loudly if something has changed it. */
function patch(source: string, from: string, to: string) {
  if (!source.includes(from)) throw new Error(`The room's shader no longer contains: ${from}`)
  return source.replace(from, to)
}

/** The carboy: clear glass without a second render of the room, and beer that the sun shines into. */
export default function Carboy({ module }: PartProps) {
  useEffect(() => {
    module.object.traverse((node) => {
      if (!(node instanceof Mesh)) return
      const material = node.material as MeshStandardMaterial
      if (material.name === 'carboy-glass') {
        node.castShadow = node.receiveShadow = false
        node.renderOrder = 1
        makeClear(material)
      }
      if (material.name === 'beer') makeBeer(material)
      if (material.name === 'krausen') makeFoam(material)
    })
  }, [module])
  return null
}

/** Reflections at full strength over a view that is dimmed only at the edges, where glass is thick. */
function makeClear(material: MeshStandardMaterial) {
  if (material.transparent) return
  material.transparent = true
  material.depthWrite = false
  material.blending = CustomBlending
  material.blendSrc = OneFactor
  material.blendDst = OneMinusSrcAlphaFactor
  const lit = material.onBeforeCompile
  material.onBeforeCompile = (shader, gl) => {
    lit(shader, gl)
    shader.fragmentShader = patch(
      patch(shader.fragmentShader, 'void main() {', `${NOISE}\nvoid main() {`),
      '#include <opaque_fragment>',
      `float rim = 1.0 - saturate(dot(normalize(vViewPosition), normal));
       diffuseColor.a = 0.05 + 0.65 * rim * rim * rim;
       outgoingLight += rim * rim * rim * vec3(0.085, 0.056, 0.03); // edges pipe light
       // The foam once stood higher, and left its mark.
       float mark = smoothstep(0.012, 0.0, abs(vRoomPosition.y - 0.332)) * smoothstep(0.35, 0.8, foamNoise(vRoomPosition * vec3(90.0, 160.0, 90.0)));
       outgoingLight += mark * 0.35 * vec3(0.20, 0.115, 0.045);
       diffuseColor.a = max(diffuseColor.a, 0.35 * mark);
       #include <opaque_fragment>`,
    )
  }
  material.customProgramCacheKey = () => 'room:clear-glass'
}

/** Bubbles and brown patches of hops and yeast, too small to model. */
function makeFoam(material: MeshStandardMaterial) {
  if (material.customProgramCacheKey() === 'room:foam') return
  const lit = material.onBeforeCompile
  material.onBeforeCompile = (shader, gl) => {
    lit(shader, gl)
    shader.fragmentShader = patch(
      patch(shader.fragmentShader, 'void main() {', `${NOISE}\nvoid main() {`),
      '#include <color_fragment>',
      `#include <color_fragment>
       float bubbles = foamNoise(vRoomPosition * 420.0) * 0.6 + foamNoise(vRoomPosition * 190.0) * 0.4;
       float scum = smoothstep(0.45, 0.8, foamNoise(vRoomPosition * 38.0) * 0.7 + bubbles * 0.3);
       diffuseColor.rgb *= (0.62 + 0.62 * bubbles) * mix(vec3(1.0), vec3(0.62, 0.45, 0.28), scum);`,
    )
  }
  material.customProgramCacheKey = () => 'room:foam'
}

function makeBeer(material: MeshStandardMaterial) {
  if (material.customProgramCacheKey() === 'room:beer') return
  const lit = material.onBeforeCompile
  material.onBeforeCompile = (shader, gl) => {
    lit(shader, gl)
    shader.fragmentShader = patch(
      patch(shader.fragmentShader, 'void main() {', `${BEER}\nvoid main() {`),
      '#include <opaque_fragment>',
      `outgoingLight = beerLight(vRoomPosition, normalize(transformDirectionByInverseViewMatrix(normal, viewMatrix)),
         texture2D(lightMap, vLightMapUv).rgb * lightMapIntensity * RECIPROCAL_PI);
       #include <opaque_fragment>`,
    )
  }
  material.customProgramCacheKey = () => 'room:beer'
}
