import type { Page } from '@playwright/test'
import { admin } from './support/data'
import { expect, test } from './support/fixtures'
import { freezeTime } from './support/terminal'

// The runtime switch, `deskExperience` in /config.js, and the full-window
// terminal it turns on. The rest of the suite runs with the switch off.

/** Where the terminal's big panel is, relative to the window's edges. */
async function gaps(page: Page) {
  const panel = (await page.getByRole('main').boundingBox())!
  const { width, height } = page.viewportSize()!
  return {
    left: panel.x,
    right: width - panel.x - panel.width,
    bottom: height - panel.y - panel.height,
  }
}

/** The name on the old monitor's bezel. The same words are in the header. */
const brandLabel = (page: Page) =>
  page.getByText('petzko.sh', { exact: true }).and(page.locator(':not(header *)'))

test.describe('switched on', () => {
  test.beforeEach(({ backend }) => {
    backend.runtimeConfig = { deskExperience: 'on' }
  })

  test.describe('with motion', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } })

    test('the terminal is there at once, and the first key is its own', async ({
      page,
      terminal,
    }) => {
      // Time never moves, so nothing that waits on a timer can have happened.
      await freezeTime(page)
      await page.goto('/')
      await terminal.expectExperience('terminal')
      await terminal.expectReady()
      await terminal.expectHome()
      await expect(terminal.splash).toBeHidden()
      await terminal.press('a')
      await terminal.expectSection('about')
    })

    test('changing theme shakes the picture, which then settles', async ({ page, terminal }) => {
      await terminal.open()
      const position = () => terminal.panel.boundingBox()
      const atRest = await position()

      const devtools = await page.context().newCDPSession(page)
      await devtools.send('Animation.enable')
      // Slow enough to be caught in the act on any machine, then fast.
      await devtools.send('Animation.setPlaybackRate', { playbackRate: 0.05 })
      await terminal.press('t')
      await terminal.expectTheme('amber')
      await expect.poll(position).not.toEqual(atRest)
      await devtools.send('Animation.setPlaybackRate', { playbackRate: 10 })
      await expect.poll(position).toEqual(atRest)
    })
  })

  test('the terminal fills the window at any size, with no monitor', async ({ page, terminal }) => {
    await terminal.open()
    await expect(brandLabel(page)).toHaveCount(0)
    for (const [width, height] of [
      [1920, 1080],
      [3440, 1440],
      [844, 390],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height })
      await expect.poll(async () => Math.max(...Object.values(await gaps(page)))).toBeLessThan(70)
      const { left, right } = await gaps(page)
      expect(left).toBeLessThanOrEqual(32)
      expect(right).toBeCloseTo(left)
      await expect(terminal.header).toBeInViewport({ ratio: 1 })
      await expect(terminal.footer).toBeInViewport({ ratio: 1 })
    }
  })

  test('the terminal and the admin keep clear of a notch', async ({ page, backend, terminal }) => {
    backend.admin = admin
    await page.setViewportSize({ width: 844, height: 390 })
    await terminal.open()
    const before = await gaps(page)
    const devtools = await page.context().newCDPSession(page)
    await devtools.send('Emulation.setSafeAreaInsetsOverride', {
      insets: { left: 59, right: 59, bottom: 21 },
    })
    await expect.poll(() => gaps(page)).toMatchObject({ left: 59, right: 59 })
    expect((await gaps(page)).bottom).toBeGreaterThan(before.bottom)

    await terminal.command('admin')
    const menu = (await page.getByRole('navigation').last().boundingBox())!
    const close = (await page.getByRole('button', { name: 'close' }).boundingBox())!
    expect(menu.x).toBeGreaterThanOrEqual(59)
    expect(close.x + close.width).toBeLessThanOrEqual(844 - 59)
    const save = (await page.getByRole('button', { name: 'save changes' }).boundingBox())!
    expect(save.y + save.height).toBeLessThanOrEqual(390 - 21)
  })

  test('text can be selected, and everything on the glass clicked', async ({
    page,
    backend,
    terminal,
  }) => {
    backend.admin = admin
    await terminal.open()
    await terminal.sectionRows().filter({ hasText: 'about' }).click()
    await terminal.expectSection('about')
    await terminal.panel.getByText('Paragraph 12 of').dblclick({ position: { x: 10, y: 8 } })
    expect(await page.evaluate(() => getSelection()!.toString().trim())).toBe('Paragraph')

    await terminal.header.getByRole('button', { name: 'Cycle theme' }).click()
    await terminal.expectTheme('amber')
    await terminal.footer.getByRole('button', { name: 'Back', exact: true }).click()
    await terminal.expectHome()

    // The two overlays draw over the terminal, each in its own way.
    await terminal.command('sign')
    await page.getByRole('textbox', { name: 'Your name' }).click()
    await terminal.press('Escape')
    await terminal.command('admin')
    await page.getByText(admin.email).click()
  })
})

test.describe('not switched on', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } })

  const cases: Record<string, unknown[]> = {
    off: [{ deskExperience: 'off' }],
    missing: [{ buildEnv: 'staging' }, {}],
    invalid: ['ON', 'on ', 'true', '', true, 1, null, ['on'], { on: 'on' }].map(
      (deskExperience) => ({ deskExperience }),
    ),
  }
  for (const [name, configs] of Object.entries(cases)) {
    test(`${name}: the splash plays on the old monitor`, async ({ page, backend, terminal }) => {
      await freezeTime(page)
      for (const config of configs) {
        backend.runtimeConfig = config as Record<string, unknown>
        await page.goto('/')
        await terminal.expectExperience('splash')
        await expect(terminal.splash).toBeVisible()
        await expect(brandLabel(page)).toBeVisible()
      }
    })
  }

  test('a config that is absent or broken counts as off', async ({ page, backend, terminal }) => {
    await freezeTime(page)
    backend.on('GET /config.js', () => ({ status: 404 }))
    await page.goto('/')
    await terminal.expectExperience('splash')

    backend.on('GET /config.js', () => ({
      contentType: 'application/javascript',
      body: 'window.__APP_ENV__ = { deskExperience: "on',
    }))
    await page.goto('/')
    await terminal.expectExperience('splash')
    await expect.poll(() => backend.pageErrors.splice(0)).toHaveLength(1)
  })

  test.describe('with reduced motion', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } })

    test('the terminal is on the old monitor too', async ({ page, terminal }) => {
      await terminal.open()
      await expect(brandLabel(page)).toBeVisible()
    })
  })
})
