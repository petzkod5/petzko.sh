import { parentPort, workerData } from 'node:worker_threads'
import { encodeToKTX2 } from 'ktx2-encoder'
import sharp from 'sharp'

const { image, pixels, slot, uastc } = workerData
const color = slot === 'color'
const png = await sharp(image).resize(pixels).toColourspace('srgb').png({ compressionLevel: 1 }).toBuffer()

// ETC1S: a quarter of UASTC's size. Only right in front of the camera do its 4x4 blocks show.
const ktx2 = await encodeToKTX2(new Uint8Array(png), {
  isUASTC: uastc,
  ...(uastc && { needSupercompression: true, enableRDO: true, rdoQualityLevel: 2.5 }),
  generateMipmap: true,
  compressionLevel: 2,
  qualityLevel: { color: 200, normal: 255, roughness: 128 }[slot],
  isNormalMap: slot === 'normal',
  isPerceptual: color,
  isSetKTX2SRGBTransferFunc: color,
  imageDecoder: async (bytes) => {
    const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    return { data: new Uint8Array(data), width: info.width, height: info.height }
  },
})
parentPort.postMessage(ktx2)
