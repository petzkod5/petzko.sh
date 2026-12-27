import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const checkout = fileURLToPath(new URL('../..', import.meta.url))

/** Downloads and finished textures. Several checkouts may share these, even at the same time. */
export const cache = path.resolve(process.env.ROOM_CACHE || path.join(checkout, 'room', '.cache'))

/** Bakes and pictures, for this checkout alone. */
export const workspace = path.join(
  cache,
  'checkouts',
  `${path.basename(checkout)}-${createHash('sha256').update(checkout).digest('hex').slice(0, 8)}`,
)

/** Write a shared file all at once, so that no other build, now or later, finds half of it. */
export async function share(file, bytes) {
  const part = `${file}.${randomUUID()}.part`
  await writeFile(part, bytes)
  try {
    await rename(part, file)
  } catch (error) {
    await rm(part, { force: true })
    // Windows won't replace a file that is being read. Then another build has just finished it.
    if (!existsSync(file)) throw error
  }
}
