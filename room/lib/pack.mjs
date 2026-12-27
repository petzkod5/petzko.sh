import { readFile, writeFile } from 'node:fs/promises'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dedup, prune, quantize, reorder, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

/** Compress one module's geometry. Returns the names of the textures its materials ask for. */
export async function packModel(source, target) {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready])
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
  const document = await io.read(source)
  const materials = document.getRoot().listMaterials()
  for (const material of materials) {
    material.setExtension('KHR_materials_specular', null).setExtension('KHR_materials_ior', null)
  }
  await document.transform(
    dedup(),
    // Without keepAttributes the lightmap's UVs, which no material mentions, would be deleted.
    prune({ keepAttributes: true, keepExtras: true }),
    weld(),
    reorder({ encoder: MeshoptEncoder }),
    quantize({ quantizePosition: 14, quantizeTexcoord: 14, quantizeNormal: 10 }),
  )
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER })
  await io.write(target, document)
  return materials.map((material) => material.getExtras().texture).filter(Boolean)
}

/**
 * Pack linear light into an 8-bit AVIF: divided by `range`, sRGB-encoded, and dithered so dim
 * walls don't band. `shrink` averages that many pixels each way.
 */
export async function packLight(source, target, { width, height, range }, shrink = 1) {
  const bytes = await readFile(source)
  const light = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
  const [w, h] = [width / shrink, height / shrink]
  const out = Buffer.alloc(w * h * 3)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dither = noise(x, y)
      for (let c = 0; c < 3; c++) {
        let sum = 0
        for (let j = 0; j < shrink; j++) {
          const row = height - 1 - (y * shrink + j) // Blender's rows run bottom to top
          for (let i = 0; i < shrink; i++) sum += light[(row * width + x * shrink + i) * 3 + c]
        }
        const value = Math.min(1, Math.max(0, sum / (shrink * shrink * range)))
        out[(y * w + x) * 3 + c] = Math.min(255, Math.floor(toSrgb(value) * 255 + dither))
      }
    }
  }
  const avif = await sharp(out, { raw: { width: w, height: h, channels: 3 } })
    .avif({ quality: 72, chromaSubsampling: '4:4:4', effort: 5 })
    .toBuffer()
  await writeFile(target, avif)
}

const toSrgb = (x) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055)

function noise(x, y) {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return n - Math.floor(n)
}
