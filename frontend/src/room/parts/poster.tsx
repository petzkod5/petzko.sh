import { useEffect } from 'react'
import { Mesh, type MeshStandardMaterial } from 'three'
import type { PartProps } from '../Room'

/**
 * The picture and the glass in front of it are one surface: matt colors under a gloss. Glass
 * reflects at its front and its back, so about twice what three.js assumes.
 */
export default function Poster({ module }: PartProps) {
  useEffect(() => {
    module.object.traverse((node) => {
      if (!(node instanceof Mesh)) return
      const material = node.material as MeshStandardMaterial
      if (material.name !== 'poster' || material.customProgramCacheKey() === 'room:glazed') return
      const lit = material.onBeforeCompile
      material.onBeforeCompile = (shader, gl) => {
        lit(shader, gl)
        const from = '#include <lights_physical_fragment>'
        if (!shader.fragmentShader.includes(from)) throw new Error(`The room's shader no longer contains: ${from}`)
        shader.fragmentShader = shader.fragmentShader.replace(
          from,
          `${from}\nmaterial.specularColor = material.specularColorBlended = vec3(0.085);`,
        )
      }
      material.customProgramCacheKey = () => 'room:glazed'
    })
  }, [module])
  return null
}
