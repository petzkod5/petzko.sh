import { expect, test } from './support/fixtures'

test.beforeEach(async ({ terminal }) => {
  await terminal.open()
})

test('browser Back returns from a section to home', async ({ page, terminal }) => {
  await terminal.press('a')
  await terminal.expectSection('about')
  await page.goBack()
  await terminal.expectHome()

  // And the terminal still works from there.
  await terminal.press('c')
  await terminal.expectSection('contact')
  await page.goBack()
  await terminal.expectHome()
})

test('one Back returns home however many sections were jumped between', async ({
  page,
  terminal,
}) => {
  await terminal.command('about')
  await terminal.command('stats')
  await terminal.command('system')
  await terminal.expectSection('system')
  await page.goBack()
  await terminal.expectHome()
  // Nothing is left over: the next Back leaves the site.
  await page.goBack()
  await expect(page).toHaveURL('about:blank')
})

test('Back closes help first and keeps the section', async ({ page, terminal }) => {
  await terminal.press('p')
  await terminal.expectSection('portfolio')
  await terminal.press('?')
  await expect(terminal.help).toBeVisible()

  await page.goBack()
  await expect(terminal.help).toBeHidden()
  await terminal.expectSection('portfolio')
  await page.goBack()
  await terminal.expectHome()
})

test('Back closes the command line first and keeps the section', async ({ page, terminal }) => {
  await terminal.press('p')
  await terminal.expectSection('portfolio')
  await terminal.press(':')
  await expect(terminal.commandLine).toBeFocused()

  await page.goBack()
  await expect(terminal.commandLine).toBeHidden()
  await terminal.expectSection('portfolio')
  await page.goBack()
  await terminal.expectHome()
})

test('the on-screen ways back also return home', async ({ terminal }) => {
  await terminal.press('a')
  await terminal.expectSection('about')
  await terminal.footer.getByRole('button', { name: 'Back', exact: true }).click()
  await terminal.expectHome()

  await terminal.press('a')
  await terminal.expectSection('about')
  await terminal.breadcrumb.getByRole('button', { name: 'Back to home' }).click()
  await terminal.expectHome()
})
