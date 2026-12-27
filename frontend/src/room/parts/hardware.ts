import { useThree } from '@react-three/fiber'
import { useLayoutEffect } from 'react'
import {
  Color,
  CustomBlending,
  Mesh,
  MeshBasicMaterial,
  ShaderChunk,
  SrcColorFactor,
  ZeroFactor,
  type MeshStandardMaterial,
} from 'three'
import { extend, swap } from '../extend'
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

/**
 * One material for everything that differs only in its numbers, so that it is drawn in one go.
 * room/lib/pack.mjs leaves them with every corner: the color, which three.js reads by itself, and
 * the roughness, the depth of the bumps and the metalness, which this reads.
 */
function readFinish(material: MeshStandardMaterial) {
  return extend(material, 'finish', (shader) => {
    shader.vertexShader = swap(
      shader.vertexShader,
      'void main() {',
      'attribute vec3 _finish;\nvarying vec3 vFinish;\nvoid main() {\nvFinish = _finish;',
    )
    const changes = {
      'void main() {': 'varying vec3 vFinish;\nvoid main() {',
      '#include <roughnessmap_fragment>': '#include <roughnessmap_fragment>\nroughnessFactor *= vFinish.x;',
      '#include <normal_fragment_maps>': swap(
        ShaderChunk.normal_fragment_maps,
        'mapN.xy *= normalScale;',
        'mapN.xy *= normalScale * vFinish.y;',
      ),
      '#include <metalnessmap_fragment>': '#include <metalnessmap_fragment>\nmetalnessFactor *= vFinish.z;',
    }
    for (const [from, to] of Object.entries(changes)) shader.fragmentShader = swap(shader.fragmentShader, from, to)
  })
}

/** What every piece of the old computer needs: lamps that follow the screen, and ink on its plastic. */
export function useHardware(module: RoomModule, power: number) {
  const invalidate = useThree((state) => state.invalidate)

  useLayoutEffect(() => {
    const undo: (() => void)[] = []
    module.object.traverse((node) => {
      if (!(node instanceof Mesh)) return
      if (node.material.userData.shadow === false) node.castShadow = false
      if (node.geometry.hasAttribute('_finish')) undo.push(readFinish(node.material))
    })
    return () => undo.forEach((undo) => undo())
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
