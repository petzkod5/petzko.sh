import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import { share } from './cache.mjs'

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
 * Get every source file, from `<cache>/sources` or else from the web. Resolves to their contents by
 * `<source>/<file>`, with zips unpacked. A file whose hash differs from the pinned one stops the
 * build; one with no hash yet prints it.
 */
export async function fetchSources(sources, cache) {
  const contents = {}
  const problems = []
  async function get(id, name, { url, sha256: pinned }) {
    const file = path.join(cache, 'sources', id, name)
    let bytes = existsSync(file) ? await readFile(file) : undefined
    if (!bytes || sha256(bytes) !== pinned) {
      console.log(`downloading ${url}`)
      const response = await fetch(url)
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
      bytes = Buffer.from(await response.arrayBuffer())
      const actual = sha256(bytes)
      if (actual !== pinned) {
        throw new Error(`${url}\n  pinned sha256  ${pinned ?? '(none: check the file, then pin the hash below)'}\n  actual sha256  ${actual}`)
      }
      await mkdir(path.dirname(file), { recursive: true })
      await share(file, bytes)
    }
    const unpacked = name.endsWith('.zip') ? unzipSync(bytes) : { [name]: bytes }
    for (const [entry, content] of Object.entries(unpacked)) contents[`${id}/${path.basename(entry)}`] = content
  }
  await Promise.all(
    Object.entries(sources).flatMap(([id, { files }]) =>
      Object.entries(files).map(([name, pin]) => get(id, name, pin).catch((error) => problems.push(error.message))),
    ),
  )
  if (problems.length) throw new Error(problems.join('\n'))
  return contents
}

/**
 * The files that modules draw themselves: what `modules/<module>/draw.mjs` returns, by
 * `<module>/<file>`. It gets the downloaded sources, for fonts and the like. Drawing takes seconds,
 * so the results are kept in `<cache>/drawn` until something that goes into them changes: the
 * script, the module's own sources.json, or a file that the script lists in `reads`.
 */
export async function drawSources(modulesDir, sources, cache) {
  const drawn = {}
  for (const module of await readdir(modulesDir)) {
    const folder = path.join(modulesDir, module)
    if (!existsSync(path.join(folder, 'draw.mjs'))) continue
    const { default: draw, reads = [] } = await import(pathToFileURL(path.join(folder, 'draw.mjs')))
    const inputs = await Promise.all(['draw.mjs', 'sources.json', ...reads].map((name) => readFile(path.join(folder, name))))
    const kept = path.join(cache, 'drawn', `${module}.${sha256(inputs.map(sha256).join()).slice(0, 12)}`)
    const index = path.join(kept, 'index.json') // written last, so it lists only what is there
    if (!existsSync(index)) {
      const files = Object.entries(await draw(sources))
      await mkdir(kept, { recursive: true })
      await Promise.all(files.map(([name, bytes]) => share(path.join(kept, name), bytes)))
      await share(index, JSON.stringify(files.map(([name]) => name)))
    }
    for (const name of JSON.parse(await readFile(index, 'utf8'))) drawn[`${module}/${name}`] = await readFile(path.join(kept, name))
  }
  return drawn
}
