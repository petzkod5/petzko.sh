import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures'

// The 3D room on its own at /?preview=room, which needs the desk experience
// switched on. Small windows, because CI draws the room without a GPU.

const PREVIEW = '/?preview=room'

const room = (page: Page) =>
  page.getByRole('img', { name: 'A desk by a curtained window at sunset' })

/** The whole room has been drawn and has faded in. */
async function expectShown(page: Page) {
  await expect(room(page).locator('> *')).toHaveCSS('opacity', '1', { timeout: 20_000 })
}

/** The path of every file the page asks for from now on. */
function recordFiles(page: Page) {
  const files: string[] = []
  page.on('request', (request) => files.push(new URL(request.url()).pathname))
  return files
}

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

    await room(page)
      .locator('canvas')
      .evaluate((canvas: HTMLCanvasElement) =>
        canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext(),
      )
    await terminal.expectExperience('terminal')
    await terminal.expectReady()
  })

  test('phones get their own, smaller files', async ({ page }) => {
    const files = recordFiles(page)
    await page.goto(PREVIEW)
    await expectShown(page)
    const desktop = only3D(files.splice(0))

    const devtools = await page.context().newCDPSession(page)
    await devtools.send('Emulation.setDeviceMetricsOverride', {
      ...{ width: 180, height: 390, screenWidth: 390, screenHeight: 844 },
      ...{ deviceScaleFactor: 1, mobile: true },
    })
    await page.goto(PREVIEW)
    await expectShown(page)
    const phone = only3D(files)

    const shared = phone.filter((file) => desktop.includes(file))
    expect(shared.filter((file) => !/\.(glb|wasm)$/.test(file))).toEqual([])
    expect(phone).toHaveLength(desktop.length)
  })

  const failures: Record<string, (page: Page) => Promise<unknown>> = {
    'a room file is missing': (page) => page.route(/\.glb$/, (route) => route.abort()),
    'the 3D code is missing': (page) => page.route(/\/Room-[^/]+\.js$/, (route) => route.abort()),
    'WebGL is unavailable': (page) =>
      page.addInitScript(() => {
        HTMLCanvasElement.prototype.getContext = () => null
      }),
  }
  for (const [name, arrange] of Object.entries(failures)) {
    test(`the terminal opens when ${name}`, async ({ page, terminal }) => {
      await arrange(page)
      await page.goto(PREVIEW)
      await terminal.expectExperience('terminal')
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
