import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures'
import { THEMES } from './support/terminal'

const saveTheme = (page: Page, name: string) =>
  page.addInitScript((value) => localStorage.setItem('petzko:theme', value), name)

test('t cycles through every theme and back to the first', async ({ terminal }) => {
  await terminal.open()
  await terminal.expectTheme('green')
  for (const name of ['amber', 'ibm', 'white', 'green'] as const) {
    await terminal.press('t')
    await terminal.expectTheme(name)
  }
})

for (const { name } of THEMES) {
  test(`:theme ${name} applies and survives a reload`, async ({ page, terminal }) => {
    // Start from another theme, so that green has something to change too.
    const other = name === 'amber' ? 'ibm' : 'amber'
    await terminal.open()
    await terminal.command(`theme ${other}`)
    await terminal.expectTheme(other)

    await terminal.command(`theme ${name}`)
    await terminal.expectTheme(name)
    await page.reload()
    await terminal.expectReady()
    await terminal.expectTheme(name)
  })
}

test(':theme alone cycles, and an unknown name changes nothing', async ({ terminal }) => {
  await terminal.open()
  await terminal.command('theme')
  await terminal.expectTheme('amber')
  await terminal.command('theme mauve')
  await terminal.expectTheme('amber')
})

test('an unknown saved theme falls back to green', async ({ page, terminal }) => {
  await saveTheme(page, 'mauve')
  await terminal.open()
  await terminal.expectTheme('green')
  await terminal.press('t')
  await terminal.expectTheme('amber')
})

test('a saved theme colors the page before the app has loaded', async ({ page }) => {
  await saveTheme(page, 'amber')
  // Hold the application bundle back for good.
  await page.route('**/assets/*.js', () => {})
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.locator('body')).toHaveCSS('color', 'rgb(255, 176, 0)')
  await expect(page.locator('#root')).toBeEmpty()
})
