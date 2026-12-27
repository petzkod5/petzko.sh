import { useLayoutEffect } from 'react'
import { Mesh } from 'three'
import type { PartProps } from '../Room'

/** Paints the things on the shelves. They share one material, and carry their colours as the mesh's second set. */
export default function Shelves({ module }: PartProps) {
  useLayoutEffect(() => {
    const undo: (() => void)[] = []
    module.object.traverse((node) => {
      if (!(node instanceof Mesh) || node.material.name !== 'shelf-things') return
      const { geometry } = node
      const plain = geometry.getAttribute('color')
      geometry.setAttribute('color', geometry.getAttribute('color_1'))
      undo.push(() => geometry.setAttribute('color', plain))
    })
    return () => undo.forEach((change) => change())
  }, [module])
  return null
}
