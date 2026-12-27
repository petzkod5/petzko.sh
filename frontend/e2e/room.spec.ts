import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures'

// The 3D room on its own at /?preview=room, which needs the desk experience
// switched on. Small windows, because CI draws the room without a GPU.

const PREVIEW = '/?preview=room'

const room = (page: Page) =>
  page.getByRole('img', { name: 'A desk by a curtained window at sunset' })

/** Loading and drawing the whole room takes a while on CI's slower machines. */
const patiently = { timeout: 60_000 }

/** The whole room has been drawn and has faded in. */
async function expectShown(page: Page) {
  test.slow()
  await expect(room(page).locator('> *')).toHaveCSS('opacity', '1', patiently)
}

/** The path of every file the page asks for from now on. */
function recordFiles(page: Page) {
  const files: string[] = []
  page.on('request', (request) => files.push(new URL(request.url()).pathname))
  return files
}

/** How bright part of the room's picture is on average, from 0 to 255. */
async function brightness(page: Page, picture: Buffer, [x, y, width, height]: [number, number, number, number]) {
  return page.evaluate(
    async ({ base64, x, y, width, height }) => {
      const file = new Blob([Uint8Array.from(atob(base64), (byte) => byte.charCodeAt(0))])
      const image = await createImageBitmap(file, x, y, width, height)
      const pen = new OffscreenCanvas(width, height).getContext('2d')!
      pen.drawImage(image, 0, 0)
      const colors = pen.getImageData(0, 0, width, height).data.filter((_, i) => i % 4 < 3)
      return colors.reduce((sum, color) => sum + color, 0) / colors.length
    },
    { base64: picture.toString('base64'), x, y, width, height },
  )
}

const assets = path.join(import.meta.dirname, '../src/room/assets')

/** What the room is built from, which is what must be there. The assets can't tell what they lack. */
const modules = readdirSync(path.join(import.meta.dirname, '../../room/modules'))

/** The page loaded the whole room: `profile`'s version of everything but the shared models and poster. */
async function expectFilesOf(profile: 'desktop' | 'phone', page: Page, files: string[]) {
  const loaded = await Promise.all(
    files.map(async (file) => {
      const [, name, extension] = /([^/]+)-[\w-]{8}\.(glb|ktx2|avif)$/.exec(file) ?? []
      if (!name) return []
      const folder = extension === 'glb' ? 'desktop' : profile
      const source = name === 'poster' && extension === 'avif' ? '../poster.avif' : `${folder}/${name}.${extension}`
      const body = await (await page.request.get(file)).body()
      expect(body.equals(readFileSync(path.join(assets, source))), `${file} is ${source}`).toBe(true)
      return [`${name}.${extension}`]
    }),
  )
  expect(loaded.flat().sort()).toEqual([...readdirSync(path.join(assets, 'desktop')), 'poster.avif'].sort())
  expect(loaded.flat().filter((file) => file.endsWith('.glb')).sort()).toEqual(modules.map((name) => `${name}.glb`).sort())
}

test('the chair can roll and turn, and no module has lost its browser code', () => {
  const chair = readFileSync(path.join(assets, 'desktop/chair.glb'))
  const { nodes } = JSON.parse(chair.toString('utf8', 20, 20 + chair.readUInt32LE(12)))
  expect(nodes.map(({ name }: { name: string }) => name)).toEqual(expect.arrayContaining(['chair', 'chair-seat']))

  // Without these the room still opens, only looking wrong.
  const parts = ['belts', 'carboy', 'chair', 'curtain', 'homelab', 'plants', 'poster', 'rug', 'shelves']
  const missing = parts.filter((name) => !existsSync(path.join(import.meta.dirname, `../src/room/parts/${name}.tsx`)))
  expect(missing).toEqual([])
})

const only3D = (files: string[]) => files.filter((file) => /\.(glb|ktx2|avif|wasm)$/.test(file))

test.describe('switched on', () => {
  test.use({ viewport: { width: 320, height: 180 } })
  test.beforeEach(({ backend }) => {
    backend.runtimeConfig = { deskExperience: 'on' }
  })

  test('the room is drawn from hashed files, and losing it opens the terminal', async ({
    page,
    terminal,
  }) => {
    const files = recordFiles(page)
    await page.goto(PREVIEW)
    await terminal.expectExperience('preview')
    await expectShown(page)
    // An empty picture would compress to almost nothing.
    expect((await room(page).screenshot()).length).toBeGreaterThan(10_000)

    // The fixture has already failed the test if any of it came from elsewhere.
    const kinds = new Set(only3D(files).map((file) => file.split('.').pop()))
    expect([...kinds].sort()).toEqual(['avif', 'glb', 'ktx2', 'wasm'])
    for (const file of only3D(files)) expect(file).toMatch(/^\/assets\/.+-[\w-]{8}\.\w+$/)
    await expectFilesOf('desktop', page, files)

    await room(page)
      .locator('canvas')
      .evaluate((canvas: HTMLCanvasElement) =>
        canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext(),
      )
    await terminal.expectExperience('terminal')
    await terminal.expectReady()
  })

  test('the sun lights the room, and the furniture casts shadows', async ({ page }) => {
    await page.goto(PREVIEW)
    await expectShown(page)
    const picture = await room(page).screenshot()
    // Two parts of the bare wall left of the poster. Without the sun they are equally bright, and
    // without shadows both are in the sun, but the furniture shades the lower one.
    const sunlit = await brightness(page, picture, [2, 84, 24, 10])
    const shade = await brightness(page, picture, [2, 110, 24, 10])
    const window = await brightness(page, picture, [262, 20, 34, 26])
    expect(shade, 'the shade is not black').toBeGreaterThan(30)
    expect(sunlit, 'the sun is clearly brighter than the shade').toBeGreaterThan(1.3 * shade)
    expect(window, 'the window is the brightest').toBeGreaterThan(sunlit)
  })

  test('phones get their own, smaller files', async ({ page }) => {
    const files = recordFiles(page)
    const devtools = await page.context().newCDPSession(page)
    await devtools.send('Emulation.setDeviceMetricsOverride', {
      ...{ width: 180, height: 390, screenWidth: 390, screenHeight: 844 },
      ...{ deviceScaleFactor: 1, mobile: true },
    })
    await page.goto(PREVIEW)
    await expectShown(page)
    await expectFilesOf('phone', page, files)
  })

  const failures: Record<string, (page: Page) => Promise<unknown>> = {
    'a room file is missing': (page) => page.route(/\.glb$/, (route) => route.abort()),
    'the 3D code is missing': (page) => page.route(/\/Room-[^/]+\.js$/, (route) => route.abort()),
    'WebGL is unavailable': (page) =>
      page.addInitScript(() => {
        HTMLCanvasElement.prototype.getContext = () => null
      }),
    // Only drawing a frame copies one buffer to another; loading the room doesn't.
    'a frame cannot be drawn': (page) =>
      page.addInitScript(() => {
        WebGL2RenderingContext.prototype.blitFramebuffer = () => {
          throw new Error('Drawing failed')
        }
      }),
  }
  for (const [name, arrange] of Object.entries(failures)) {
    test(`the terminal opens when ${name}`, async ({ page, terminal }) => {
      test.slow()
      await arrange(page)
      await page.goto(PREVIEW)
      await terminal.expectExperience('terminal', patiently)
      await terminal.expectReady()
      await terminal.expectHome()
    })
  }
})

test('nothing 3D is requested unless the switch is on and the preview asked for', async ({
  page,
  backend,
  terminal,
}) => {
  const files = recordFiles(page)
  const visits: [path: string, config: Record<string, unknown>][] = [
    [PREVIEW, { deskExperience: 'off' }],
    [PREVIEW, {}],
    [PREVIEW, { deskExperience: 'true' }],
    ['/', { deskExperience: 'on' }],
    ['/?preview=', { deskExperience: 'on' }],
    ['/?preview=desk', { deskExperience: 'on' }],
  ]
  for (const [path, config] of visits) {
    backend.runtimeConfig = config
    await page.goto(path)
    await terminal.expectExperience('terminal')
    await terminal.expectReady()
  }

  expect(only3D(files)).toEqual([])
  const scripts = [...new Set(files.filter((file) => file.endsWith('.js')))]
  expect(scripts.length).toBeGreaterThan(1)
  for (const script of scripts) {
    expect(await (await page.request.get(script)).text(), script).not.toContain('WebGLRenderer')
  }
})
