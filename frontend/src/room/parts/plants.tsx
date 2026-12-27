import { useLayoutEffect } from 'react'
import { Mesh, type MeshStandardMaterial } from 'three'
import { extend, shineThrough, swap } from '../extend'
import type { PartProps } from '../Room'

// Leaves come with u from margin to margin, and v from stalk to tip in one of 16 bands; see plants/module.py.
const VEINS = /* glsl */ `
centroid varying vec2 vLeaf;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
/** Height of the leaf's surface, in metres, and how much this spot belongs to a vein. */
float veins(vec2 leaf, out float vein) {
  float side = abs(leaf.x);
  float count = leaf.y * COUNT - side * SWEEP;
  float blur = fwidth(count);
  float wave = 0.5 + 0.5 * cos(PI2 * count);
  vein = mix(0.35, pow(wave, 6.0), 1.0 - smoothstep(0.25, 0.7, blur)) * smoothstep(0.0, 0.08, side) * (1.0 - 0.6 * side);
  float rib = 1.0 - smoothstep(0.012, 0.05, side);
  float height = 0.00014 * wave * (1.0 - smoothstep(0.2, 0.6, blur)) * smoothstep(0.0, 0.15, side);
  vein = max(vein * 0.55, rib);
  return height;
}
`

/** The colour of sunlight that has come through, the veins' own colour, how many there are and how far they sweep forward. */
const LEAVES: Record<string, { through: string; veins: string; count: string; sweep: string }> = {
  leaf: { through: 'vec3(0.105, 0.150, 0.012)', veins: 'vec3(0.150, 0.215, 0.075)', count: '48.0', sweep: '4.0' },
  'leaf-under': { through: 'vec3(0.105, 0.150, 0.012)', veins: 'vec3(0.190, 0.250, 0.110)', count: '48.0', sweep: '4.0' },
  'vine-leaf': { through: 'vec3(0.150, 0.230, 0.018)', veins: 'vec3(0.150, 0.240, 0.080)', count: '6.0', sweep: '1.4' },
}

/** Draws the veins of the leaves, tells each leaf from the next, and lets the sun shine through them. */
export default function Plants({ module }: PartProps) {
  useLayoutEffect(() => {
    const leaves = new Set<MeshStandardMaterial>()
    module.object.traverse((node) => {
      if (node instanceof Mesh && node.material.name in LEAVES) leaves.add(node.material)
    })
    const undo = [...leaves].map((material) => {
      const { through, veins, count, sweep } = LEAVES[material.name]
      return extend(material, material.name, (shader) => {
        shader.vertexShader = `centroid varying vec2 vLeaf;\n${swap(
          shader.vertexShader,
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvLeaf = vec2(uv.x * 2.0 - 1.0, uv.y * 16.0);',
        )}`
        let fragment = shader.fragmentShader
        fragment = swap(
          fragment,
          '#include <map_fragment>',
          `float which = floor(vLeaf.y);
           float vein;
           float height = veins(vec2(vLeaf.x, vLeaf.y - which), vein);
           diffuseColor.rgb *= 0.78 + 0.5 * hash(which);
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 1.12, 0.8), hash(which + 7.0) * 0.6);
           diffuseColor.rgb = mix(diffuseColor.rgb, ${veins}, vein * 0.42);
           // Margins dry out a little.
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.12, 0.05), 0.5 * smoothstep(0.965, 1.0, abs(vLeaf.x)));`,
        )
        fragment = swap(
          fragment,
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
             vec3 acrossX = cross(dy, normal), acrossY = cross(normal, dx);
             float area = dot(dx, acrossX);
             vec3 slope = sign(area) * (dFdx(height) * acrossX + dFdy(height) * acrossY);
             normal = normalize(abs(area) * normal - slope);
           }`,
        )
        fragment = shineThrough(fragment, `${through} * (1.0 - 0.45 * vein)`)
        shader.fragmentShader = swap(fragment, 'void main() {', `#define COUNT ${count}\n#define SWEEP ${sweep}\n${VEINS}\nvoid main() {`)
      })
    })
    return () => undo.forEach((change) => change())
  }, [module])
  return null
}
