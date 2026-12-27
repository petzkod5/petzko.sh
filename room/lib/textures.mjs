import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import sharp from 'sharp'
import { share } from './cache.mjs'

/** Roughness and normals carry less visible detail than color, so they ship smaller. */
const SCALE = { color: 1, normal: 1, roughness: 0.5 }
const PHONE = 0.5
/** How well each slot is compressed, up to 255. */
const QUALITY = { color: 200, normal: 255, roughness: 128 }

/**
 * Turn sources (from fetchSources) into the images both Blender and the browser use, so they agree
 * on every pixel.
 * Results are named by a hash of their recipe, and only made once.
 *
 * A texture's `part` keeps only that share of its width and height, from the top left, for things
 * too small to show more. `fine` compresses the color less, so that no square blocks show up close.
 *
 * Returns, per texture and slot: `image` for Blender, and `ship(profile)`, which resolves to a
 * compressed KTX2 file.
 */
export async function makeTextures(textures, sources, cache) {
  const dir = path.join(cache, 'textures')
  await mkdir(dir, { recursive: true })
  const made = {}
  await Promise.all(
    Object.entries(textures).flatMap(([name, { size = 1024, part, fine, ...slots }]) =>
      Object.entries(slots).map(async ([slot, recipe]) => {
        const source = sources[recipe.from]
        if (!source) throw new Error(`${name}: no source file is called ${recipe.from}`)
        const hash = createHash('sha256')
          .update(source)
          .update(JSON.stringify(part ? [recipe, slot, part] : [recipe, slot]))
          .digest('hex')
          .slice(0, 12)
        const image = path.join(dir, `${name}-${slot}.${hash}.png`)
        if (!existsSync(image)) await share(image, await (await adjust(source, recipe, part)).png({ compressionLevel: 3 }).toBuffer())

        const ship = async (profile) => {
          const pixels = size * SCALE[slot] * (profile === 'phone' ? PHONE : 1)
          const quality = fine && slot === 'color' ? 255 : QUALITY[slot]
          const file = path.join(dir, `${name}-${slot}.${hash}.${pixels}.q${quality}.ktx2`)
          if (!existsSync(file)) await encode({ image, file, pixels, slot, quality })
          return file
        }
        ;(made[name] ??= {})[slot] = { image, ship }
      }),
    ),
  )
  return made
}

async function adjust(source, { channel, greyscale, normalise, modulate, linear }, part) {
  let image = sharp(source)
  if (part) {
    const { width, height } = await image.metadata()
    image = image.extract({ left: 0, top: 0, width: width * part[0], height: height * part[1] })
  }
  if (channel !== undefined) image = image.extractChannel(channel)
  if (greyscale) image = image.greyscale()
  if (normalise) image = image.normalise()
  if (modulate) image = image.modulate(modulate)
  if (linear) image = image.linear(...linear)
  return image
}

const waiting = []
let running = 0

/** Compress in a worker: it is slow and synchronous, and every core helps. */
async function encode(job) {
  if (running >= Math.max(1, availableParallelism() / 2)) await new Promise((go) => waiting.push(go))
  running++
  try {
    const ktx2 = await new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./ktx2-worker.mjs', import.meta.url), { workerData: job, stdout: true })
      worker.once('message', resolve)
      worker.once('error', reject)
    })
    await share(job.file, ktx2)
  } finally {
    running--
    waiting.shift()?.()
  }
}
