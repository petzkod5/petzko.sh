import { useEffect, useMemo } from 'react'
import {
  Box3,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  Vector3,
  type MeshStandardMaterial,
} from 'three'
import { belts, type Belt } from '../belts'
import type { PartProps } from '../Room'
import scene from '../scene.json'

const BLACK = '#0d0e13'

/** The cotton and the rank bar, a little brighter than life because the evening light is so warm. */
const RANKS: Record<Belt['rank'], { cotton: string; bar: string }> = {
  white: { cotton: '#e6e0d0', bar: BLACK },
  blue: { cotton: '#2259c8', bar: BLACK },
  purple: { cotton: '#5f2dc0', bar: BLACK },
  brown: { cotton: '#5c321a', bar: BLACK },
  black: { cotton: BLACK, bar: '#b8141a' },
}
const PLACES = 5
const shown: readonly (Belt | undefined)[] = belts
const TAPE = '#ece8dd'

const ROWS = 9
const STITCHES = 10

/** Shows the belts listed in ../belts.ts, and draws what is too fine to model: stitching, wear and stripes. */
export default function Belts({ module }: PartProps) {
  useEffect(() => {
    check(shown)
    const made = [stitching(1), stitching(2.5)]
    const [relief, barRelief] = made
    module.object.traverse((node) => {
      if (!(node instanceof Mesh)) return
      const material = node.material as MeshStandardMaterial
      const [, bar, place] = /^belt-(bar-)?(\d)$/.exec(material.name) ?? []
      if (!place) return
      const belt = shown[Number(place)]
      node.visible = belt !== undefined
      if (!belt) return
      const { cotton, bar: barColor } = RANKS[belt.rank]
      const cloth = bar ? worn(barColor, 0.35, 1, belt.stripes) : worn(cotton, 1, 20)
      made.push(cloth)
      material.color.set(1, 1, 1)
      material.map = cloth
      material.normalMap = bar ? barRelief : relief
      makeMatt(material)
      material.needsUpdate = true
    })
    return () => made.forEach((texture) => texture.dispose())
  }, [module])

  // The bake leaves no shadow of what can change, so each belt on show brings its own soft one.
  const shadows = useMemo(() => {
    const centers: Vector3[] = []
    module.object.traverse((node) => {
      const [, place] = /^belt-(\d)$/.exec(node instanceof Mesh ? node.material.name : '') ?? []
      if (place && shown[Number(place)]) centers.push(new Box3().setFromObject(node).getCenter(new Vector3()))
    })
    return centers.map(({ x, y }) => new Vector3(x, y - 0.02, 0.0015 - scene.room.max[1]))
  }, [module])
  return shadows.map((position) => (
    <mesh key={position.x} position={position}>
      <planeGeometry args={[0.15, 0.5]} />
      <shaderMaterial vertexShader={shadowVertexShader} fragmentShader={shadowFragmentShader} transparent depthWrite={false} />
    </mesh>
  ))
}

const shadowVertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const shadowFragmentShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vec2 off = abs(vUv - 0.5) * 2.0;
  float edge = smoothstep(1.0, 0.15, off.x) * smoothstep(1.0, 0.7, off.y);
  gl_FragColor = vec4(0.0, 0.0, 0.0, 0.34 * edge);
}
`

/** Cotton hardly shines. three.js gives everything the gloss of plastic, which turns black brown in the sun. */
function makeMatt(material: MeshStandardMaterial) {
  if (material.customProgramCacheKey() === 'room:cotton') return
  const lit = material.onBeforeCompile
  material.onBeforeCompile = (shader, gl) => {
    lit(shader, gl)
    const from = '#include <lights_physical_fragment>'
    if (!shader.fragmentShader.includes(from)) throw new Error(`The room's shader no longer contains: ${from}`)
    shader.fragmentShader = shader.fragmentShader.replace(
      from,
      `${from}\nmaterial.specularColor = material.specularColorBlended = vec3(0.006);`,
    )
  }
  material.customProgramCacheKey = () => 'room:cotton'
}

/** The type checker catches these too, but not on the dev server. */
function check(list: readonly (Belt | undefined)[]) {
  if (list.length > PLACES) throw new Error(`belts.ts lists ${list.length} belts, and the rack holds ${PLACES}`)
  list.forEach((belt, i) => {
    const which = `belts.ts, belt ${i + 1}:`
    if (!belt || !Object.keys(RANKS).includes(belt.rank)) {
      throw new Error(`${which} there is no rank "${belt?.rank}". There are: ${Object.keys(RANKS).join(', ')}`)
    }
    if (![0, 1, 2, 3, 4].includes(belt.stripes)) throw new Error(`${which} stripes must be 0 to 4, not ${belt.stripes}`)
  })
}

/** How deep a point lies in the seams, 0 to 1. `x` runs across the belt. */
const seam = (x: number) => Math.exp(-((((x * ROWS) % 1) - 0.5) ** 2) / 0.018) * (x > 0.02 && x < 0.98 ? 1 : 0)

/** A normal map of the stitching, one belt width long, repeated `times` along the belt. */
function stitching(times: number) {
  const size = 256
  const height = (i: number, j: number) => {
    const [x, y] = [((i + size) % size) / size, ((j + size) % size) / size]
    const stitch = Math.abs(Math.sin(Math.PI * y * STITCHES)) ** 0.5
    const weave = 0.08 * Math.sin(2 * Math.PI * y * 40) * Math.sin(2 * Math.PI * x * 40)
    return seam(x) * (0.62 * stitch - 1) + weave
  }
  return texture(size, size, times, (i, j) => {
    const [dx, dy] = [height(i + 1, j) - height(i - 1, j), height(i, j + 1) - height(i, j - 1)]
    const length = Math.hypot(dx * 2.4, dy * 2.4, 1)
    return [-dx * 2.4, -dy * 2.4, 1].map((n) => 128 + (127 * n) / length)
  })
}

/**
 * Dyed cotton, paler where it has rubbed: along the edges and in patches. The picture covers
 * `widths` belt widths. On the bar, stripes of tape go on from the belt's end.
 */
function worn(dye: string, amount: number, widths: number, stripes = 0) {
  const [width, height] = [64, widths === 1 ? 256 : 1024]
  const color = new Color(dye)
  // Black fades to charcoal, and never as far as the paler dyes, or it turns brown in the sun.
  const fade = dye === BLACK ? 0.09 : 0.5
  const [pale, tape] = [color.clone().lerp(new Color('#cfd0cc'), fade), new Color(TAPE)]
  const mixed = new Color()
  const map = texture(width, height, 1 / widths, (i, j) => {
    const [x, y] = [(i + 0.5) / width, j / height]
    const patches = 0.5 + 0.25 * Math.sin(2 * Math.PI * (3 * y + 0.4 * x)) + 0.25 * Math.sin(2 * Math.PI * (7 * y - 0.7 * x) + 1)
    const edge = Math.exp(-Math.min(x, 1 - x) / 0.03)
    const wear = amount * (0.07 + 0.16 * patches + (0.25 + 0.4 * patches) * edge + 0.1 * (hash(i, j) - 0.5))
    const taped = Array.from({ length: stripes }, (_, k) => 0.85 - 0.18 * k).some((at) => Math.abs(y - at) < 0.045)
    if (taped) mixed.copy(tape).multiplyScalar(0.9 + 0.1 * hash(i, j))
    else mixed.copy(color).lerp(pale, Math.min(1, wear)).multiplyScalar(1 - 0.42 * seam(x))
    return mixed.convertLinearToSRGB().toArray().map((n) => n * 255)
  })
  map.colorSpace = SRGBColorSpace
  return map
}

function texture(width: number, height: number, repeat: number, at: (i: number, j: number) => number[]) {
  const pixels = new Uint8Array(width * height * 4)
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) pixels.set([...at(i, j), 255], (j * width + i) * 4)
  const map = new DataTexture(pixels, width, height, RGBAFormat)
  map.wrapS = map.wrapT = RepeatWrapping
  map.repeat.set(1, repeat)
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
