import { useLayoutEffect } from 'react'
import { Mesh, type MeshStandardMaterial } from 'three'
import { extend, swap } from '../extend'
import type { PartProps } from '../Room'

/**
 * Weaves the rug from the curtain's linen: once at the size of its threads, and once larger and turned
 * around. The thick threads of the second still show from across the room, and keep the first from repeating.
 */
export default function Rug({ module }: PartProps) {
  useLayoutEffect(() => {
    const woven = new Set<MeshStandardMaterial>()
    module.object.traverse((node) => {
      if (node instanceof Mesh && ['rug', 'rug-border'].includes(node.material.name)) woven.add(node.material)
    })
    const undo = [...woven].map((material) =>
      extend(material, 'rug', (shader) => {
        shader.fragmentShader = swap(
          shader.fragmentShader,
          '#include <map_fragment>',
          `float even = textureLod(map, vMapUv, 16.0).r;
           float fine = texture2D(map, vMapUv).r / even - 1.0;
           float thick = texture2D(map, vMapUv.yx * vec2(0.41, 0.33) + 0.37).r / even - 1.0;
           float thread = clamp(0.5 * fine + 0.8 * thick, -0.6, 0.9);
           // Two yarns: a warm one below, a paler gray one on top.
           diffuseColor.rgb *= (1.0 + 0.62 * thread) * mix(vec3(1.0), vec3(0.95, 1.0, 1.07), clamp(1.6 * thread, -1.0, 1.0));`,
        )
      }),
    )
    return () => undo.forEach((change) => change())
  }, [module])
  return null
}
