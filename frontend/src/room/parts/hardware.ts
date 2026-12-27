import { useThree } from '@react-three/fiber'
import { useLayoutEffect } from 'react'
import {
  Color,
  CustomBlending,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  SrcColorFactor,
  ZeroFactor,
  type MeshStandardMaterial,
} from 'three'
import type { RoomModule } from '../loadRoom'

// Below zero, so that the room's tone mapping leaves some color in it.
const LAMP = new Color(-0.1, 0.8, -0.05)

/** The meshes of a module that are made of one material. */
export function meshesOf(module: RoomModule, material: string) {
  const meshes: Mesh<Mesh['geometry'], MeshStandardMaterial>[] = []
  module.object.traverse((node) => {
    if (node instanceof Mesh && node.material.name === material) meshes.push(node)
  })
  return meshes
}

/** What every piece of the old computer needs: lamps that follow the screen, and ink on its plastic. */
export function useHardware(module: RoomModule, power: number) {
  const invalidate = useThree((state) => state.invalidate)

  // The parts are hollow, and by default only surfaces that face away from the sun cast a shadow.
  useLayoutEffect(() => {
    module.object.traverse((node) => {
      if (node instanceof Mesh) node.material.shadowSide = DoubleSide
    })
  }, [module])

  useLayoutEffect(() => {
    for (const { material } of meshesOf(module, 'lamp-green')) {
      material.emissive.copy(LAMP)
      material.emissiveIntensity = power
    }
    invalidate()
  }, [module, power, invalidate])

  // Ink darkens whatever it is printed on, so it takes on its light, shadows and reflections.
  useLayoutEffect(() => {
    const printed = meshesOf(module, 'print')
    if (!printed.length) return
    const exported = printed[0].material
    const ink = new MeshBasicMaterial({
      map: exported.map,
      blending: CustomBlending,
      blendSrc: ZeroFactor,
      blendDst: SrcColorFactor,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
    for (const mesh of printed) {
      mesh.material = ink as never
      mesh.castShadow = mesh.receiveShadow = false
      mesh.renderOrder = 1
    }
    return () => {
      for (const mesh of printed) mesh.material = exported
      ink.dispose()
    }
  }, [module])
}
