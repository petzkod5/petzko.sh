import { useEffect } from 'react'
import { CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, Vector3, type MeshStandardMaterial } from 'three'
import { direction, fromBlender } from '../lighting'
import type { PartProps } from '../Room'
import scene from '../scene.json'

// As in room/modules/carboy/module.py.
const CENTER = fromBlender([1.6, 1.32, 0])
const [RADIUS, FLOOR, LEVEL] = [0.136, 0.006, 0.3]

const vec3 = (v: Vector3) => `vec3(${v.toArray().map((n) => n.toFixed(5)).join(', ')})`
const { room } = scene

/**
 * Looks into the beer. It is a cylinder, so where a ray leaves it takes one line of maths and no
 * extra rendering: the ray bends on its way in and out, which turns the room behind upside down
 * the way a real bottle does, and the beer keeps the blue and green of what comes through: gold
 * where it is thin, brown where it is deep.
 *
 * A little haze glows on the side towards the sun. That is on purpose, and not what would happen:
 * the real sun never gets down to this corner. It follows the sun's settings in scene.json, so
 * changing those changes the glow.
 */
const BEER = /* glsl */ `
const vec3 beerCenter = ${vec3(CENTER)};
const vec3 beerSun = ${vec3(direction(scene.sun))};
const vec3 beerDye = vec3(7.0, 11.5, 27.0);
const vec3 beerHaze = vec3(9.0, 14.5, 36.0);

float beerExit(vec3 point, vec3 ray) {
  vec2 p = point.xz - beerCenter.xz, d = ray.xz;
  float a = max(dot(d, d), 1e-4), b = dot(p, d);
  float side = (-b + sqrt(max(b * b - a * (dot(p, p) - ${(RADIUS * RADIUS).toFixed(6)}), 0.0))) / a;
  float end = ((ray.y > 0.0 ? ${LEVEL.toFixed(3)} : ${FLOOR.toFixed(3)}) - point.y) / (abs(ray.y) < 1e-4 ? (ray.y > 0.0 ? 1e-4 : -1e-4) : ray.y);
  return min(side, max(end, 0.0));
}

/** What is behind the bottle, as brightness and in soft shapes: dark floorboard seams, pale skirting, wall. */
float behind(vec3 point, vec3 ray) {
  float toWall = min(
    ray.x > 0.0 ? (${room.max[0].toFixed(3)} - point.x) / max(ray.x, 1e-3) : 9.0,
    ray.z < 0.0 ? (point.z + 1.62) / max(-ray.z, 1e-3) : 9.0);
  float height = point.y + ray.y * min(toWall, 1.5);
  vec3 hit = point + ray * min(toWall, point.y / max(-ray.y, 1e-3));
  float seam = exp(-pow((fract(hit.z / 0.14) - 0.5) * 6.0, 2.0));
  float wall = mix(1.5, 0.95, smoothstep(0.06, 0.13, height)) + 0.5 * smoothstep(0.3, 1.2, height);
  return mix(0.85 - 0.65 * seam, wall, smoothstep(-0.03, 0.03, height));
}

vec3 beerLight(vec3 point, vec3 normal, vec3 baked) {
  vec3 view = normalize(point - cameraPosition);
  vec3 ray = refract(view, normal, 1.0 / 1.34);
  float far = beerExit(point, ray);

  vec3 leaves = point + ray * far;
  vec3 wall = normalize(vec3(beerCenter.x - leaves.x, 0.0, beerCenter.z - leaves.z));
  float through = 1.0 - 1.34 * 1.34 * (1.0 - pow(dot(ray, wall), 2.0));
  vec3 onward = 1.34 * ray - (1.34 * dot(ray, wall) + sqrt(max(through, 0.0))) * wall;
  // Seen at a slant the far side is a mirror, and shows only more beer. So do the foam and the floor.
  float clear = smoothstep(0.0, 0.4, through)
    * smoothstep(${LEVEL.toFixed(3)}, ${(LEVEL - 0.05).toFixed(3)}, leaves.y) * smoothstep(${FLOOR.toFixed(3)}, ${(FLOOR + 0.05).toFixed(3)}, leaves.y);
  // The thick glass bends the edges outwards, so they show less beer than the ray says.
  float depth = far * mix(0.08, 1.0, smoothstep(0.0, 0.8, dot(-view, normal)));
  vec3 light = baked * vec3(1.95, 1.7, 1.15) * mix(0.5, behind(leaves, onward), clear) * exp(-beerDye * depth);

  float phase = 0.35 + 0.65 * pow(0.5 + 0.5 * dot(ray, beerSun), 3.0);
  float stride = far / 6.0;
  for (int i = 0; i < 6; i++) {
    float into = (float(i) + 0.5) * stride;
    vec3 at = point + ray * into;
    float lit = beerExit(at, beerSun);
    light += ${vec3(new Vector3().fromArray(scene.sun.color).multiplyScalar(scene.sun.strength * scene.sun.throughCurtain))} * phase * 0.42 * stride
      * exp(-beerHaze * (into + lit));
  }
  // Yeast on the bottom.
  float sediment = smoothstep(0.028, 0.016, point.y + 0.002 * sin(40.0 * point.x) );
  return mix(light + baked * vec3(0.014, 0.005, 0.0), baked * vec3(0.42, 0.27, 0.12), sediment);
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

/**
 * GLSL: the curtained window as the glass reflects it. The bottle stands so close to it that a true
 * reflection is a hard-edged splinter, so this one is as seen from further off: a soft bright patch
 * that bends with the shoulder, with a hint of the window's cross.
 */
const WINDOW = /* glsl */ `
vec3 curtainedWindow(vec3 ray) {
  const vec3 towards = ${vec3(fromBlender([0.42, -0.62, 1.1]).normalize())};
  vec3 across = normalize(cross(towards, vec3(0.0, 1.0, 0.0)));
  float facing = dot(ray, towards);
  if (facing <= 0.0) return vec3(0.0);
  vec2 at = vec2(dot(ray, across), dot(ray, cross(across, towards))) / facing;
  vec2 pane = smoothstep(vec2(0.85, 0.75), vec2(0.15, 0.1), abs(at));
  vec2 cross = 1.0 - 0.28 * exp(-at * at / 0.012);
  return pane.x * pane.y * cross.x * cross.y * vec3(2.1, 1.35, 0.72);
}
`

/** Reflections at full strength over a view that is dimmed only at the edges, where glass is thick. */
function makeClear(material: MeshStandardMaterial) {
  if (material.transparent) return
  material.transparent = true
  material.depthWrite = false
  material.roughness = 0.4 // the window is added on its own, below
  material.blending = CustomBlending
  material.blendSrc = OneFactor
  material.blendDst = OneMinusSrcAlphaFactor
  const lit = material.onBeforeCompile
  material.onBeforeCompile = (shader, gl) => {
    lit(shader, gl)
    shader.fragmentShader = patch(
      patch(shader.fragmentShader, 'void main() {', `${NOISE}\n${WINDOW}\nvoid main() {`),
      '#include <opaque_fragment>',
      `float rim = 1.0 - saturate(dot(normalize(vViewPosition), normal));
       float edge = rim * rim * rim;
       float empty = smoothstep(0.30, 0.34, vRoomPosition.y);
       diffuseColor.a = mix(0.02, 0.09, empty) + mix(0.3, 0.65, empty) * edge;
       // Thick edges pipe light, and show most where there is no beer behind them.
       outgoingLight += (edge * mix(0.35, 1.4, empty) + 0.05 * empty) * mix(vec3(0.19, 0.095, 0.02), vec3(0.17, 0.112, 0.06), empty);
       vec3 outside = normalize(transformDirectionByInverseViewMatrix(normal, viewMatrix));
       vec3 mirrored = reflect(normalize(vRoomPosition - cameraPosition), outside);
       outgoingLight += (0.07 + 0.93 * pow(rim, 5.0)) * curtainedWindow(mirrored);
       // The foam once stood higher, and left its mark.
       float mark = smoothstep(0.012, 0.0, abs(vRoomPosition.y - 0.332)) * smoothstep(0.35, 0.8, foamNoise(vRoomPosition * vec3(90.0, 160.0, 90.0)));
       outgoingLight += mark * 0.35 * vec3(0.20, 0.115, 0.045);
       diffuseColor.a = max(diffuseColor.a, 0.35 * mark);
       #include <opaque_fragment>`,
    )
  }
  material.customProgramCacheKey = () => 'room:clear-glass'
}

/** Bubbles, and a faint tan where hops and yeast collect. Too small to model. */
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
       float scum = smoothstep(0.2, 0.9, foamNoise(vRoomPosition * 30.0) * 0.6 + foamNoise(vRoomPosition * 75.0) * 0.25 + bubbles * 0.15);
       diffuseColor.rgb *= (0.70 + 0.56 * bubbles) * mix(vec3(1.06), vec3(0.88, 0.79, 0.64), scum);`,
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
