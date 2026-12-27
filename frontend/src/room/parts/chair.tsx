import { useLayoutEffect } from 'react'
import { DoubleSide, Mesh, MeshDepthMaterial, ShaderMaterial, type MeshStandardMaterial } from 'three'
import { extend, shineThrough, swap } from '../extend'
import type { PartProps } from '../Room'

/** GLSL: how much of the net is thread where `at` is, in metres. Averages out before it can shimmer. */
const NET = /* glsl */ `
const vec2 PITCH = vec2(0.0034, 0.0046);
float threads(vec2 at, out float hole) {
  vec2 pixel = fwidth(at) / PITCH;
  float blur = max(pixel.x, pixel.y);
  // Oval holes in staggered rows.
  hole = cos(PI2 * at.x / PITCH.x) * cos(PI * at.y / PITCH.y);
  float edge = 0.08 + 2.2 * blur;
  float fine = 1.0 - smoothstep(0.12 - edge, 0.12 + edge, hole);
  // Every few rows are knitted tighter, which is what still shows from across the room.
  float coarse = 0.05 * cos(PI2 * at.x / 0.0136) * (1.0 - smoothstep(0.25, 0.6, pixel.x / 4.0));
  float seen = 1.0 - smoothstep(0.28, 0.62, blur);
  hole *= seen;
  return mix(0.60, fine, seen) + coarse;
}
`

/** The chair: every part shaded by the others, a mesh to see through, and a soft shadow on the floor. */
export default function Chair({ module }: PartProps) {
  useLayoutEffect(() => {
    const undo: (() => void)[] = []
    const done = new Set<MeshStandardMaterial>()
    module.object.traverse((node) => {
      if (!(node instanceof Mesh)) return
      const material = node.material as MeshStandardMaterial
      if (material.name === 'chair-shade') undo.push(floorShade(node))
      else {
        if (!done.has(material)) undo.push(material.name === 'chair-net' ? net(material) : occluded(material))
        done.add(material)
        if (material.name === 'chair-net') undo.push(thinShadow(node))
      }
    })
    return () => undo.forEach((change) => change())
  }, [module])
  return null
}

/** The second UV set holds how open each vertex is to the room; see occlude() in forms.py. */
function occluded(material: MeshStandardMaterial) {
  return extend(material, 'open', (shader) => {
    shader.vertexShader = `varying vec3 vSpot;\n${swap(
      passOpen(shader.vertexShader),
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvSpot = (modelMatrix * vec4(position, 1.0)).xyz - modelMatrix[3].xyz;',
    )}`
    // Hands, sleeves and dust: no plastic is equally shiny all over.
    const fragment = swap(
      dimByOpen(shader.fragmentShader),
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
       roughnessFactor *= 0.82 + 0.4 * (0.65 * blotches(vSpot * 21.0) + 0.35 * blotches(vSpot * 67.0));`,
    )
    shader.fragmentShader = `varying vec3 vSpot;\n${swap(fragment, 'void main() {', `${BLOTCHES}\nvoid main() {`)}`
  })
}

/** GLSL: smooth noise, 0 to 1. */
const BLOTCHES = /* glsl */ `
float corner(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float blotches(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(corner(i), corner(i + vec3(1, 0, 0)), f.x), mix(corner(i + vec3(0, 1, 0)), corner(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(corner(i + vec3(0, 0, 1)), corner(i + vec3(1, 0, 1)), f.x), mix(corner(i + vec3(0, 1, 1)), corner(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`

const passOpen = (vertex: string) =>
  `attribute vec2 uv1;\ncentroid varying float vOpen;\n${swap(vertex, '#include <begin_vertex>', '#include <begin_vertex>\nvOpen = uv1.x;')}`

const dimByOpen = (fragment: string) =>
  `centroid varying float vOpen;\n${swap(
    fragment,
    '#include <aomap_fragment>',
    `// Light bounces around in a white corner, less so in a dark one.
     float seen = saturate(vOpen);
     vec3 open = vec3(seen) / (1.0 - 0.8 * saturate(diffuseColor.rgb) * (1.0 - seen));
     reflectedLight.indirectDiffuse *= open;
     reflectedLight.indirectSpecular *= mix(0.35, 1.0, computeSpecularOcclusion(saturate(dot(geometryNormal, geometryViewDir)), seen, material.roughness));`,
  )}`

function net(material: MeshStandardMaterial) {
  const { transparent, depthWrite, side } = material
  Object.assign(material, { transparent: true, depthWrite: false, side: DoubleSide })
  const undo = extend(material, 'net', (shader) => {
    shader.vertexShader = `varying vec2 vNet;\n${swap(
      passOpen(shader.vertexShader),
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvNet = uv;',
    )}`
    let fragment = dimByOpen(shader.fragmentShader)
    fragment = swap(
      fragment,
      '#include <map_fragment>',
      `float hole;
       float thread = threads(vNet, hole);
       // Seen at a slant, threads hide the holes behind them.
       float facing = max(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.12);
       diffuseColor.a = 1.0 - pow(max(1.0 - thread, 0.0), 1.0 / facing);
       diffuseColor.rgb *= 1.15 - 0.55 * hole;`,
    )
    shader.fragmentShader = `varying vec2 vNet;\n${swap(fragment, 'void main() {', `${NET}\nvoid main() {`)}`
    shader.fragmentShader = shineThrough(shader.fragmentShader, 'vec3(0.022, 0.019, 0.016)')
  })
  return () => {
    undo()
    Object.assign(material, { transparent, depthWrite, side })
  }
}

/** The mesh lets a good part of the sun through. The shadow's soft edge smooths out the pattern. */
function thinShadow(mesh: Mesh) {
  const depth = new MeshDepthMaterial({ side: DoubleSide })
  depth.onBeforeCompile = (shader) => {
    shader.fragmentShader = swap(
      shader.fragmentShader,
      'void main() {',
      `void main() {
        if (mod(floor(gl_FragCoord.x) + 2.0 * floor(gl_FragCoord.y), 5.0) < 2.0) discard;`,
    )
  }
  mesh.customDepthMaterial = depth
  mesh.renderOrder = 1 // in front of the curtain, from anywhere in the room
  return () => {
    mesh.customDepthMaterial = undefined
    depth.dispose()
  }
}

/** What the chair takes from the light on the floor under it. It rolls along, so no lightmap can hold it. */
function floorShade(mesh: Mesh) {
  const flat = mesh.material
  const material = new ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec2 uv1;
      varying float vOpen;
      void main() {
        vOpen = uv1.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vOpen;
      void main() {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - pow(min(vOpen * 1.03, 1.0), 1.7));
      }`,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  })
  mesh.material = material
  mesh.castShadow = false
  mesh.renderOrder = -1
  return () => {
    mesh.material = flat
    material.dispose()
  }
}
