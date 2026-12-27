import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import { freezeTime } from './support/terminal'

test.use({ contextOptions: { reducedMotion: 'no-preference' } })

test.describe('with time under control', () => {
  test.beforeEach(async ({ page, terminal }) => {
    await freezeTime(page)
    await page.goto('/')
    await expect(terminal.splash).toBeVisible()
  })

  test('the splash plays, the terminal builds, then takes input', async ({ page, terminal }) => {
    await page.clock.runFor(1000)
    await expect(terminal.splash).toContainText('PETZKO BIOS')

    await page.clock.runFor(2500)
    await expect(terminal.splash).toContainText('Welcome to petzko.sh')

    // The splash holds for five seconds in all...
    await page.clock.runFor(1499)
    await expect(terminal.splash).toBeVisible()
    await terminal.expectExperience('splash')
    await page.clock.runFor(1)
    await terminal.expectExperience('assembling')
    await expect(terminal.footer).toContainText('constructing…')
    await expect(terminal.splash).toBeHidden()

    // ...and the build animation for 1.8 more.
    await page.clock.runFor(1799)
    await expect(terminal.footer).toContainText('constructing…')
    await page.clock.runFor(1)
    await terminal.expectExperience('terminal')
    await expect(terminal.footer).not.toContainText('constructing…')
    await terminal.expectReady()
    await terminal.expectHome()
    await terminal.press('a')
    await terminal.expectSection('about')
  })

  test('input in the first moments does not skip', async ({ page, terminal }) => {
    await page.clock.runFor(1499)
    await terminal.press('x')
    await page.mouse.click(400, 300)
    // Had either one skipped, the skip hint could no longer appear.
    await page.clock.runFor(1)
    await expect(page.getByText('press any key to skip')).toBeVisible()
    await expect(terminal.splash).toBeVisible()
  })

  test('a key press also skips the build animation', async ({ page, terminal }) => {
    await page.clock.runFor(5000)
    await expect(terminal.footer).toContainText('constructing…')
    await terminal.press('x')
    // Time stands still, so only the key can have ended it.
    await expect(terminal.footer).not.toContainText('constructing…')
    await terminal.expectReady()
    await terminal.expectHome()
  })

  const skips = {
    'a key press': (page: Page) => page.keyboard.press('a'),
    'a click anywhere': (page: Page) => page.mouse.click(400, 300),
    'the skip button': (page: Page) =>
      page.getByRole('button', { name: 'Skip boot sequence' }).click(),
  }
  for (const [name, skip] of Object.entries(skips)) {
    test(`${name} skips to the terminal`, async ({ page, terminal }) => {
      await page.clock.runFor(1500)
      await expect(page.getByText('press any key to skip')).toBeVisible()
      await skip(page)
      await terminal.expectReady()
      await expect(terminal.splash).toBeHidden()
      // The skipping key is also the "about" shortcut; it must only skip.
      await terminal.expectHome()
      await terminal.press('p')
      await terminal.expectSection('portfolio')
    })
  }
})

test('the boot runs in real time', async ({ page, terminal }) => {
  // Note in the page itself when each screen first shows. Each is up for only a
  // few seconds, so looking from out here could miss one on a busy machine.
  await page.addInitScript((screens) => {
    const seen: [string, number][] = []
    new MutationObserver(() => {
      for (const text of screens) {
        if (seen.some(([s]) => s === text)) continue
        if (document.getElementById('root')?.textContent?.includes(text)) {
          seen.push([text, performance.now()])
        }
      }
    }).observe(document, { childList: true, characterData: true, subtree: true })
    Object.assign(window, { seen })
  }, ['PETZKO BIOS', 'Welcome to petzko.sh', 'constructing…', '<?> help'])

  await page.goto('/')
  await expect(terminal.footer.getByRole('button', { name: 'Toggle help' })).toBeVisible({
    timeout: 20_000,
  })
  const seen = await page.evaluate(() => (window as unknown as { seen: [string, number][] }).seen)
  expect(seen.map(([text]) => text)).toEqual([
    'PETZKO BIOS',
    'Welcome to petzko.sh',
    'constructing…',
    '<?> help',
  ])
  expect(seen[2][1]).toBeGreaterThanOrEqual(5000)
  expect(seen[3][1]).toBeGreaterThanOrEqual(6800)
  await terminal.expectReady()
  await terminal.expectHome()
})

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })

  test('the terminal opens at once, with no splash', async ({ page, terminal }) => {
    // Time never moves, so nothing that waits on a timer can have happened.
    await freezeTime(page)
    await page.goto('/')
    await terminal.expectReady()
    await terminal.expectHome()
    await expect(terminal.splash).toBeHidden()
  })
})
