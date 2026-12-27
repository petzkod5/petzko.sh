import { useEffect } from 'react'
import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, RepeatWrapping, RGBAFormat, SRGBColorSpace, type MeshStandardMaterial } from 'three'
import type { PartProps } from '../Room'

/** The rank. Change the colors here; nothing needs to be rebuilt. A black belt's bar is red. */
const BELT = '#2c6be0'
const BAR = '#17171a'

const ROWS = 9
const STITCHES = 10

/** Rows of stitching and years of wear, drawn here because they are too fine to model. */
export default function Belt({ module }: PartProps) {
  useEffect(() => {
    const relief = stitching()
    const made = [relief]
    module.object.traverse((node) => {
      if (!(node instanceof Mesh)) return
      const material = node.material as MeshStandardMaterial
      const color = { belt: BELT, 'belt-bar': BAR }[material.name]
      if (!color) return
      const cloth = worn(new Color(color), material.name === 'belt' ? 1 : 0.35)
      made.push(cloth)
      material.color.set(1, 1, 1)
      material.map = cloth
      material.normalMap = relief
      material.needsUpdate = true
    })
    return () => made.forEach((texture) => texture.dispose())
  }, [module])
  return null
}

/** How deep a point lies in the seams, 0 to 1. `x` runs across the belt. */
const seam = (x: number) => Math.exp(-((((x * ROWS) % 1) - 0.5) ** 2) / 0.018) * (x > 0.02 && x < 0.98 ? 1 : 0)

/** A normal map one belt width long and wide. */
function stitching() {
  const size = 256
  const height = (i: number, j: number) => {
    const [x, y] = [((i + size) % size) / size, ((j + size) % size) / size]
    const stitch = Math.abs(Math.sin(Math.PI * y * STITCHES)) ** 0.5
    const weave = 0.08 * Math.sin(2 * Math.PI * y * 40) * Math.sin(2 * Math.PI * x * 40)
    return seam(x) * (0.62 * stitch - 1) + weave
  }
  return texture(size, size, 1, (i, j) => {
    const [dx, dy] = [height(i + 1, j) - height(i - 1, j), height(i, j + 1) - height(i, j - 1)]
    const length = Math.hypot(dx * 2.4, dy * 2.4, 1)
    return [-dx * 2.4, -dy * 2.4, 1].map((n) => 128 + (127 * n) / length)
  })
}

/** The dyed cotton, paler where it has rubbed: along the edges and in patches. Twenty belt widths long. */
function worn(color: Color, amount: number) {
  const [width, height, widths] = [64, 1024, 20]
  const pale = color.clone().lerp(new Color('#cfd0cc'), 0.5)
  const mixed = new Color()
  const map = texture(width, height, widths, (i, j) => {
    const [x, y] = [(i + 0.5) / width, j / height]
    const patches = 0.5 + 0.25 * Math.sin(2 * Math.PI * (3 * y + 0.4 * x)) + 0.25 * Math.sin(2 * Math.PI * (7 * y - 0.7 * x) + 1)
    const edge = Math.exp(-Math.min(x, 1 - x) / 0.03)
    const wear = amount * (0.07 + 0.16 * patches + (0.25 + 0.4 * patches) * edge + 0.1 * (hash(i, j) - 0.5))
    mixed.copy(color).lerp(pale, Math.min(1, wear)).multiplyScalar(1 - 0.42 * seam(x))
    return mixed.convertLinearToSRGB().toArray().map((n) => n * 255)
  })
  map.colorSpace = SRGBColorSpace
  return map
}

function texture(width: number, height: number, widths: number, at: (i: number, j: number) => number[]) {
  const pixels = new Uint8Array(width * height * 4)
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) pixels.set([...at(i, j), 255], (j * width + i) * 4)
  const map = new DataTexture(pixels, width, height, RGBAFormat)
  map.wrapS = map.wrapT = RepeatWrapping
  map.repeat.set(1, 1 / widths)
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 8
  map.needsUpdate = true
  return map
}

const hash = (x: number, y: number) => {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return n - Math.floor(n)
}
