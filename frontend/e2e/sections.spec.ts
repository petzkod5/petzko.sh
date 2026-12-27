import type { Page } from '@playwright/test'
import { cluster, telemetry } from './support/data'
import { expect, test } from './support/fixtures'
import { SECTIONS, type Terminal } from './support/terminal'

type SectionName = (typeof SECTIONS)[number]['name']

/** What shows that each section really rendered, not just that it was selected. */
const RENDERS: Record<SectionName, (terminal: Terminal) => Promise<void>> = {
  about: async ({ panel }) => {
    await expect(panel.getByRole('heading', { name: 'Stubbed about page' })).toBeVisible()
    await expect(panel.getByRole('img', { name: 'Portrait' })).toBeVisible()
  },
  portfolio: async ({ panel }) => {
    await expect(panel.getByRole('listitem')).toContainText([
      'Test Project One',
      'Test Project Two',
    ])
  },
  blog: async ({ panel }) => {
    await expect(panel).toContainText('blog — content coming soon')
  },
  resume: async ({ panel }) => {
    await expect(panel.getByRole('link', { name: 'download PDF' })).toBeVisible()
    await expectPainted(panel.page())
  },
  contact: async ({ panel }) => {
    await expect(panel.getByRole('listitem')).toContainText(['github', 'discord'])
  },
  stats: async ({ panel }) => {
    await expect(panel).toContainText('48,213')
    await expect(panel).toContainText('9,176')
    await expect(panel.getByRole('listitem')).toContainText(['Samwise'])
  },
  system: async ({ panel }) => {
    await expect(panel).toContainText('test-shire')
    await expect(panel).toContainText('node-pippin')
  },
}

/** The resume's PDF page has pixels on it: the stub PDF is solid red. */
async function expectPainted(page: Page) {
  const canvas = page.getByRole('main').locator('canvas')
  await expect(canvas).toBeVisible()
  await expect
    .poll(() =>
      canvas.evaluate((el: HTMLCanvasElement) =>
        Array.from(el.getContext('2d')!.getImageData(el.width / 2, el.height / 2, 1, 1).data),
      ),
    )
    .toEqual([255, 0, 0, 255])
}

for (const { name, key } of SECTIONS) {
  test(`${name} opens by shortcut, click and command`, async ({ terminal }) => {
    await terminal.open()

    await terminal.press(key)
    await terminal.expectSection(name)
    await RENDERS[name](terminal)
    await terminal.press('Escape')
    await terminal.expectHome()

    await terminal.sectionRows().filter({ hasText: name }).click()
    await terminal.expectSection(name)
    await RENDERS[name](terminal)
    await terminal.press('Escape')
    await terminal.expectHome()

    await terminal.command(name)
    await terminal.expectSection(name)
    await RENDERS[name](terminal)
  })
}

test('the hidden sections open by command', async ({ terminal }) => {
  await terminal.open()

  await terminal.command('neofetch')
  await terminal.expectSection('neofetch')
  await expect(terminal.panel).toContainText('petzko@test-shire')

  await terminal.command('uptime')
  await terminal.expectSection('uptime')
  await expect(terminal.panel).toContainText('up 12 days, 03:00, load average: 0.42, 0.36, 0.30')

  await terminal.command('top')
  await terminal.expectSection('system')
})

test('a linked project opens in a new tab', async ({ page, backend, terminal }) => {
  backend.on('GET https://github.com/test-owner/one', () => ({ body: 'the repository' }))
  await terminal.open()
  await terminal.press('p')
  await expect(terminal.selectedTile()).toContainText('Test Project One')

  const popup = page.waitForEvent('popup')
  await terminal.press('Enter')
  await expect((await popup).getByText('the repository')).toBeVisible()
  await terminal.expectSection('portfolio')

  const clicked = page.waitForEvent('popup')
  await terminal.panel.getByText('Test Project One').click()
  await expect((await clicked).getByText('the repository')).toBeVisible()
})

test('contact tiles are chosen with the arrows and copy a handle', async ({
  context,
  page,
  terminal,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await terminal.open()
  await terminal.press('c')
  await expect(terminal.selectedTile()).toContainText('github')

  await terminal.press('ArrowRight')
  await expect(terminal.selectedTile()).toContainText('discord')
  await terminal.press('Enter')
  await expect(terminal.panel.getByText('copied!')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('test.handle')

  await terminal.press('ArrowLeft')
  await expect(terminal.selectedTile()).toContainText('github')
})

test('tiles in a single column answer to j, k, G, g and a click', async ({
  context,
  page,
  terminal,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.setViewportSize({ width: 412, height: 915 })
  await terminal.open()
  await terminal.press('c')
  await expect(terminal.selectedTile()).toContainText('github')
  for (const [key, selected] of [
    ['j', 'discord'],
    ['k', 'github'],
    ['G', 'discord'],
    ['g', 'github'],
  ] as const) {
    await terminal.press(key)
    await expect(terminal.selectedTile()).toContainText(selected)
  }

  await terminal.panel.getByText('discord').click()
  await expect(terminal.panel.getByText('copied!')).toBeVisible()
})

test('the resume downloads', async ({ page, terminal }) => {
  await terminal.open()
  await terminal.press('r')
  const download = page.waitForEvent('download')
  await terminal.panel.getByRole('link', { name: 'download PDF' }).click()
  expect((await download).suggestedFilename()).toBe('resume-dark.pdf')
})

test('a visitor signs the guest log', async ({ page, terminal }) => {
  await terminal.open()
  await terminal.press('s')
  await terminal.command('sign')

  const dialog = page.getByRole('dialog', { name: 'Sign the guest log' })
  await dialog.getByRole('textbox', { name: 'Your name' }).fill('Merry')
  await terminal.press('Enter')
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('second breakfast')
  await terminal.press('Enter')
  await dialog.getByRole('button', { name: 'sign' }).click()

  await expect(dialog).toContainText('signed — entry #8')
  await expect(terminal.panel.getByRole('listitem').first()).toContainText('second breakfast')
  await expect(dialog).toBeHidden()
})

test('live updates reach the open page', async ({ backend, terminal }) => {
  await terminal.open()
  await expect(terminal.header).toContainText('Users:3')
  backend.pushUsers(42)
  await expect(terminal.header).toContainText('Users:42')

  await terminal.press('y')
  await expect(terminal.panel).toContainText('node-frodo')
  // Wait for the live socket: the first paint comes from a plain request.
  await expect(() =>
    backend.pushTelemetry({
      ...telemetry,
      clusters: [{ ...cluster, nodes: [{ ...cluster.nodes[0], name: 'node-gandalf' }] }],
    }),
  ).toPass()
  await expect(terminal.panel).toContainText('node-gandalf')
  await expect(terminal.panel).not.toContainText('node-frodo')
})

test('the runtime config names the deployment', async ({ backend, terminal }) => {
  backend.runtimeConfig = { buildEnv: 'staging', clusterId: 'test-shire' }
  await terminal.open()
  await expect(terminal.header).toContainText(/Build:staging · v\d+\.\d+\.\d+/)
  await terminal.press('y')
  await expect(terminal.panel).toContainText('serving you')
})

test('every section still opens when the API is down', async ({ backend, terminal }) => {
  backend.goOffline()
  await terminal.open()

  await terminal.command('about')
  // The content bundled into the build takes over.
  await expect(terminal.panel.getByRole('heading').first()).toBeVisible()
  await terminal.command('portfolio')
  await expect(terminal.panel.getByRole('listitem').first()).toBeVisible()
  await terminal.command('contact')
  await expect(terminal.panel.getByRole('listitem').first()).toBeVisible()
  await terminal.command('resume')
  await expect(terminal.panel).toContainText('failed to load resume')
  await terminal.command('stats')
  await expect(terminal.panel.getByText('offline')).toHaveCount(3)
  await terminal.command('system')
  await expect(terminal.panel).toContainText('telemetry unavailable')
})
