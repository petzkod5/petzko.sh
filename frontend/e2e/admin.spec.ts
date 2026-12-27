import type { Page } from '@playwright/test'
import { admin } from './support/data'
import { expect, test } from './support/fixtures'
import { freezeTime } from './support/terminal'

/** The admin editor is open and signed in. */
async function expectEditor(page: Page) {
  await expect(page.getByText(admin.email)).toBeVisible()
  await expect(page.getByText('all changes saved')).toBeVisible()
}

test('signing in returns the owner to the open admin', async ({ page, backend, terminal }) => {
  // Cloudflare Access signs the owner in, then the Worker sends them back.
  backend.on('GET /api/admin/login', () => {
    backend.admin = admin
    return { status: 302, headers: { location: '/?admin=1' } }
  })
  await terminal.open()
  await terminal.command('admin')
  await expect(page.getByText('ACCESS RESTRICTED')).toBeVisible()

  await page.getByRole('link', { name: 'authenticate' }).click()
  await expectEditor(page)
  await expect(page).toHaveURL('/')
})

test('the return parameter is used once, and others are kept', async ({
  page,
  backend,
  terminal,
}) => {
  backend.admin = admin
  await terminal.open('/?admin=1&ref=test')
  await expectEditor(page)
  await expect(page).toHaveURL('/?ref=test')

  await terminal.press('Escape')
  await expect(page.getByText(admin.email)).toBeHidden()
  await terminal.expectHome()

  await page.reload()
  await terminal.expectReady()
  await terminal.expectHome()
  await expect(page.getByText(admin.email)).toBeHidden()
  expect(backend.requests.filter((r) => r === 'GET /api/admin/me')).toHaveLength(1)
})

test('a returning visitor who is not signed in is turned away', async ({ page, terminal }) => {
  await terminal.open('/?admin=1')
  await expect(page.getByText('ACCESS RESTRICTED')).toBeVisible()
  await expect(page).toHaveURL('/')
  await terminal.press('Escape')
  await expect(page.getByText('ACCESS RESTRICTED')).toBeHidden()
  await terminal.expectHome()
})

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } })

  test('admin waits for the boot to finish', async ({ page, backend, terminal }) => {
    backend.admin = admin
    await freezeTime(page)
    await page.goto('/?admin=1')
    await expect(terminal.splash).toBeVisible()

    await page.clock.runFor(5000)
    await expect(terminal.footer).toContainText('constructing…')
    await expect(page).toHaveURL('/?admin=1')

    await page.clock.runFor(1800)
    await terminal.expectReady()
    // The admin loads on demand, and React times its reveal, so let time run.
    await page.clock.resume()
    await expectEditor(page)
    await expect(page).toHaveURL('/')
  })
})
