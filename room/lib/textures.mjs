import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import sharp from 'sharp'

/** Roughness and normals carry less visible detail than color, so they ship smaller. */
const SCALE = { color: 1, normal: 1, roughness: 0.5 }
const PHONE = 0.5

/**
 * Turn sources into the images both Blender and the browser use, so they agree on every pixel.
 * Results are named by a hash of their recipe, and only made once.
 *
 * Returns, per texture and slot: `image` for Blender, and `ship(profile)`, which resolves to a
 * compressed KTX2 file.
 */
export async function makeTextures(textures, cache) {
  const dir = path.join(cache, 'textures')
  await mkdir(dir, { recursive: true })
  const made = {}
  await Promise.all(
    Object.entries(textures).flatMap(([name, { size = 1024, ...slots }]) =>
      Object.entries(slots).map(async ([slot, recipe]) => {
        const source = path.join(cache, 'sources', recipe.from)
        const hash = createHash('sha256')
          .update(await readFile(source))
          .update(JSON.stringify([recipe, slot]))
          .digest('hex')
          .slice(0, 12)
        const image = path.join(dir, `${name}-${slot}.${hash}.png`)
        if (!existsSync(image)) await adjust(source, recipe).png({ compressionLevel: 3 }).toFile(image)

        const ship = async (profile) => {
          const pixels = size * SCALE[slot] * (profile === 'phone' ? PHONE : 1)
          const file = path.join(dir, `${name}-${slot}.${hash}.${pixels}.ktx2`)
          if (!existsSync(file)) await encode({ image, file, pixels, slot })
          return file
        }
        ;(made[name] ??= {})[slot] = { image, ship }
      }),
    ),
  )
  return made
}

function adjust(source, { channel, greyscale, normalise, modulate, linear }) {
  let image = sharp(source)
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
    await writeFile(job.file, ktx2)
  } finally {
    running--
    waiting.shift()?.()
  }
}
