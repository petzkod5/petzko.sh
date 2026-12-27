// Builds the room: downloads, textures, Blender, compression. See README.md.
//
//   npm run build                     everything, at final quality
//   npm run build -- desk             only the desk's files
//   npm run preview -- desk window    a quick look, to files git ignores
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { cache, workspace } from './lib/cache.mjs'
import { packLight, packModel } from './lib/pack.mjs'
import { drawSources, fetchSources, readSources } from './lib/sources.mjs'
import { makeTextures } from './lib/textures.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const modulesDir = path.join(here, 'modules')
const site = path.join(here, '..', 'frontend', 'src', 'room')

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { preview: { type: 'boolean', default: false } },
})
const blender = process.env.BLENDER
if (!blender || !existsSync(blender)) {
  throw new Error(`Set BLENDER to the Blender 4.5 LTS executable; see README.md. ${blender ? `There is no ${blender}` : 'It is not set'}.`)
}

const modules = (await readdir(modulesDir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name)
const everything = [...modules, 'environment']
const wanted = positionals.length ? positionals : everything
const unknown = wanted.filter((name) => !everything.includes(name))
if (unknown.length) throw new Error(`No such module: ${unknown.join(', ')}. There are: ${everything.join(', ')}.`)

const quality = options.preview
  ? { samples: 64, supersample: 1, shrink: 2 }
  : { samples: 512, supersample: 2, shrink: 1 }
const output = path.join(site, options.preview ? 'preview' : 'assets')
const work = path.join(workspace, options.preview ? 'preview' : 'final')

const started = Date.now()
const { sources, textures } = await readSources(modulesDir)
const notice = await readFile(path.join(here, '..', 'ASSETS.md'), 'utf8')
const unnamed = Object.values(sources).filter(({ page }) => !notice.includes(`(${page})`))
if (unnamed.length) throw new Error(`Name these in ASSETS.md first: ${unnamed.map(({ page }) => page).join(', ')}`)
const files = await fetchSources(sources, cache)
const made = await makeTextures(textures, { ...files, ...(await drawSources(modulesDir, files, cache)) }, cache)

await rm(work, { recursive: true, force: true })
await mkdir(work, { recursive: true })
const images = Object.fromEntries(
  Object.entries(made).map(([name, slots]) => [
    name,
    Object.fromEntries(Object.entries(slots).map(([slot, { image }]) => [slot, image])),
  ]),
)
await writeFile(path.join(work, 'textures.json'), JSON.stringify(images))
await runBlender()

// A full build starts clean, so files of deleted modules don't linger.
if (wanted.length === everything.length) await rm(output, { recursive: true, force: true })
await Promise.all(['desktop', 'phone'].map((profile) => mkdir(path.join(output, profile), { recursive: true })))

const used = new Set()
for (const name of wanted.filter((name) => modules.includes(name))) {
  const target = path.join(output, 'desktop', `${name}.glb`)
  for (const texture of await packModel(path.join(work, `${name}.glb`), target)) used.add(texture)
}

const lights = JSON.parse(await readFile(path.join(work, 'report.json'), 'utf8'))
await Promise.all([
  // Phones get the same models, and everything else at half size.
  ...Object.entries(lights).flatMap(([name, light]) =>
    ['desktop', 'phone'].map((profile) =>
      packLight(path.join(work, `${name}.f32`), path.join(output, profile, `${name}.avif`), light, profile === 'phone' ? 2 : 1),
    ),
  ),
  ...[...used].flatMap((name) =>
    Object.entries(made[name]).flatMap(([slot, { ship }]) =>
      ['desktop', 'phone'].map(async (profile) =>
        copyFile(await ship(profile), path.join(output, profile, `${name}-${slot}.ktx2`)),
      ),
    ),
  ),
])
await printSizes()

async function runBlender() {
  const scratch = path.join(cache, 'tmp')
  await mkdir(scratch, { recursive: true })
  const args = [
    ...['--background', '--factory-startup', '--python-exit-code', '1'],
    ...['--python', path.join(here, 'blender', 'build.py'), '--'],
    ...['--out', work, '--scene', path.join(site, 'scene.json'), '--textures', path.join(work, 'textures.json')],
    ...['--only', wanted.join(',')],
    ...Object.entries(quality).flatMap(([name, value]) => [`--${name}`, String(value)]),
  ]
  const env = { ...process.env, TMP: scratch, TEMP: scratch, TMPDIR: scratch }
  const child = spawn(blender, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => {
      log += chunk
      for (const line of String(chunk).split('\n')) if (line.startsWith('[room')) console.log(line.trimEnd())
      if (/rendering on (?!CPU)/.test(chunk)) keepGpuBusy(child.pid)
    })
  }
  const code = await new Promise((resolve, reject) => child.once('error', reject).once('close', resolve))
  await writeFile(path.join(work, 'blender.log'), log)
  if (code !== 0) throw new Error(`Blender failed (${code}):\n${log.slice(-4000)}`)
}

/**
 * The graphics card waits for one processor thread between steps. On a busy machine that thread
 * hardly gets a turn, and a bake takes ten times as long.
 */
function keepGpuBusy(pid) {
  try {
    os.setPriority(pid, os.constants.priority.PRIORITY_ABOVE_NORMAL)
  } catch {
    // Not every system allows it.
  }
}

async function printSizes() {
  for (const profile of ['desktop', 'phone']) {
    const dir = path.join(output, profile)
    const files = await Promise.all(
      (await readdir(dir)).map(async (name) => ({ name, bytes: (await stat(path.join(dir, name))).size })),
    )
    const total = files.reduce((sum, { bytes }) => sum + bytes, 0)
    console.log(`\n${path.relative(path.join(here, '..'), dir)}: ${total.toLocaleString('en')} bytes`)
    for (const { name, bytes } of files.sort((a, b) => b.bytes - a.bytes)) {
      console.log(`  ${bytes.toLocaleString('en').padStart(9)}  ${name}`)
    }
  }
  console.log(`\nbuilt ${wanted.join(', ')} in ${((Date.now() - started) / 1000).toFixed(0)} s`)
}
