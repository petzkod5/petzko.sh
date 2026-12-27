// Photographs the room in the browser, on this machine's GPU, from the dev page in
// ../frontend/room.html.
//
//   npm run shoot                      the standing view on a desktop and a phone
//   npm run shoot -- desk window       named views; see ../frontend/src/room/dev.tsx
//   npm run shoot -- "at=0,0,1.5&to=1,1.9,1"
//
// Prints where the pictures are. --out puts them somewhere else.
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { workspace } from './lib/cache.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const frontend = path.join(here, '..', 'frontend')
const require = createRequire(path.join(frontend, 'package.json'))
const { chromium } = require('@playwright/test')
const { createServer } = await import(pathToFileURL(path.join(path.dirname(require.resolve('vite/package.json')), 'dist/node/index.js')))

const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' } } })
const out = path.resolve(values.out ?? path.join(workspace, 'shots'))
await mkdir(out, { recursive: true })

const DESKTOP = { width: 1920, height: 1080 }
const PHONE = { width: 390, height: 844 }
const shots = positionals.length
  ? positionals.map((view) => ({
      name: view.replace(/[^\w.-]+/g, '_'),
      query: view.includes('=') ? view : view === 'standing' ? '' : `view=${view}`,
      viewport: DESKTOP,
    }))
  : [
      { name: 'standing', query: '', viewport: DESKTOP },
      { name: 'standing-phone', query: 'profile=phone', viewport: PHONE, scale: 2 },
    ]

const server = await createServer({ root: frontend, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } })
await server.listen()
const browser = await chromium.launch({
  channel: 'chrome',
  args: process.platform === 'win32' ? ['--use-angle=d3d11', '--ignore-gpu-blocklist'] : ['--ignore-gpu-blocklist'],
})
let failed = false
try {
  for (const { name, query, viewport, scale } of shots) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: scale ?? 1 })
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) console.log(`  ${message.type()}: ${message.text()}`)
    })
    page.on('pageerror', (error) => console.log(`  error: ${error.message}`))
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/room.html?${query}`)
    const state = await page.waitForSelector('[data-room=ready], [data-room=failed]', { timeout: 60_000 })
    if ((await state.getAttribute('data-room')) === 'failed') failed = true
    await page.waitForFunction(() => document.getAnimations().length === 0)
    const file = path.join(out, `${name}.png`)
    await page.screenshot({ path: file })
    console.log(file)
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
if (failed) process.exitCode = 1
