import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { unzipSync } from 'fflate'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** Every module's sources.json, merged: what to download and which textures to make from it. */
export async function readSources(modulesDir) {
  const all = { sources: {}, textures: {} }
  for (const module of await readdir(modulesDir)) {
    const file = path.join(modulesDir, module, 'sources.json')
    if (!existsSync(file)) continue
    const parsed = JSON.parse(await readFile(file, 'utf8'))
    for (const kind of ['sources', 'textures']) {
      for (const [name, entry] of Object.entries(parsed[kind] ?? {})) {
        const known = all[kind][name]
        if (known && JSON.stringify(known) !== JSON.stringify(entry)) {
          throw new Error(`${file}: "${name}" is already defined differently by another module`)
        }
        all[kind][name] = entry
      }
    }
  }
  return all
}

/**
 * Download what isn't cached yet into `<cache>/sources/<source>/`, unpacking zips there. A file
 * whose hash differs from the pinned one stops the build; one with no hash yet prints it.
 */
export async function fetchSources(sources, cache) {
  const files = Object.entries(sources).flatMap(([id, source]) =>
    Object.entries(source.files).map(([name, pin]) => ({ dir: path.join(cache, 'sources', id), name, ...pin })),
  )
  await Promise.all(
    files.map(async ({ dir, name, url, sha256: pinned }) => {
      const file = path.join(dir, name)
      if (existsSync(file) && sha256(await readFile(file)) === pinned) return

      console.log(`downloading ${url}`)
      const response = await fetch(url)
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
      const bytes = Buffer.from(await response.arrayBuffer())
      const actual = sha256(bytes)
      if (actual !== pinned) {
        throw new Error(`${url}\n  pinned sha256  ${pinned ?? '(none: check the file, then pin the hash below)'}\n  actual sha256  ${actual}`)
      }
      await mkdir(dir, { recursive: true })
      if (name.endsWith('.zip')) {
        for (const [entry, content] of Object.entries(unzipSync(bytes))) {
          if (!entry.endsWith('/')) await writeFile(path.join(dir, path.basename(entry)), content)
        }
      }
      await writeFile(`${file}.part`, bytes)
      await rename(`${file}.part`, file)
    }),
  )
}
