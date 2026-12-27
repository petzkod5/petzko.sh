import { expect, test } from './support/fixtures'
import { SECTIONS } from './support/terminal'

// The section letters are covered in sections.spec.ts, and `t` in themes.spec.ts.

test.beforeEach(async ({ terminal }) => {
  await terminal.open()
})

test('? opens help, which documents every shortcut', async ({ terminal }) => {
  await terminal.press('?')
  await expect(terminal.help).toBeVisible()
  for (const { key, name } of SECTIONS) {
    await expect(terminal.panel).toContainText(`<${key}>${name}`)
  }
  for (const entry of [
    '<j>Down',
    '<k>Up',
    '<g>Goto Top',
    '<G>Goto Bottom',
    '<:>Command',
    '<?>Help',
    '<t>Theme',
    '<S>Shell',
    '<esc>Back',
  ]) {
    await expect(terminal.panel).toContainText(entry)
  }

  await terminal.press('?')
  await terminal.expectHome()
  await terminal.press('?')
  await expect(terminal.help).toBeVisible()
  await terminal.press('Escape')
  await terminal.expectHome()
})

test('j, k, g, G and the arrows move the selection; Enter opens it', async ({ terminal }) => {
  const steps = [
    ['j', 'portfolio'],
    ['ArrowDown', 'blog'],
    ['k', 'portfolio'],
    ['ArrowUp', 'about'],
    ['k', 'about'],
    ['G', 'system'],
    ['j', 'system'],
    ['g', 'about'],
  ] as const
  await expect(terminal.selectedRow()).toContainText('about')
  for (const [key, selected] of steps) {
    await terminal.press(key)
    await expect(terminal.selectedRow()).toContainText(selected)
  }

  await terminal.press('j', 'Enter')
  await terminal.expectSection('portfolio')
})

test('j, k, g and G scroll inside a section', async ({ terminal }) => {
  await terminal.press('a')
  const top = terminal.panel.getByRole('heading', { name: 'Stubbed about page' })
  const bottom = terminal.panel.getByText('The very last line.')
  const height = async () => (await top.boundingBox())!.y
  await expect(top).toBeInViewport()
  await expect(bottom).not.toBeInViewport()
  const start = await height()

  await terminal.press('j')
  await expect.poll(height).toBeLessThan(start)
  await terminal.press('k')
  await expect.poll(height).toBe(start)

  await terminal.press('G')
  await expect(bottom).toBeInViewport()
  await expect(top).not.toBeInViewport()
  await terminal.press('g')
  await expect(top).toBeInViewport()
  await expect(bottom).not.toBeInViewport()
})

test(': opens the command line, and Escape leaves it', async ({ terminal }) => {
  await terminal.press(':')
  await expect(terminal.commandLine).toBeFocused()

  // Letters are text here, not shortcuts.
  await terminal.commandLine.pressSequentially('pat')
  await expect(terminal.commandLine).toHaveValue('pat')
  await terminal.expectHome()
  await terminal.expectTheme('green')

  await terminal.press('Escape')
  await expect(terminal.commandLine).toBeHidden()
  await terminal.expectHome()

  await terminal.command('no-such-command')
  await terminal.expectHome()
})

test('S opens the shell, which runs commands', async ({ terminal }) => {
  await terminal.press('S')
  await terminal.shell('whoami')
  await expect(terminal.panel.getByText('visitor', { exact: true })).toBeVisible()
  await terminal.shell('kubectl get nodes')
  await expect(terminal.panel).toContainText(/node-pippin\s+Ready/)
  await terminal.shell('nonsense')
  await expect(terminal.panel).toContainText('command not found: nonsense')

  await terminal.press('Escape')
  await terminal.expectHome()

  await terminal.command('shell')
  await terminal.shell('exit')
  await terminal.expectHome()

  await terminal.press('S')
  await terminal.shell('cd contact')
  await terminal.expectSection('contact')
  await expect(terminal.shellInput).toBeHidden()
})

test('t and S work inside a section too', async ({ terminal }) => {
  await terminal.press('a')
  await terminal.expectSection('about')
  await terminal.press('t')
  await terminal.expectTheme('amber')
  await terminal.press('S')
  await expect(terminal.shellInput).toBeFocused()
  await terminal.press('Escape')
  await expect(terminal.shellInput).toBeHidden()
  await terminal.expectSection('about')
})

test('the header buttons do what their keys do', async ({ terminal }) => {
  const button = (name: string) => terminal.header.getByRole('button', { name })

  await button('Toggle help').click()
  await expect(terminal.help).toBeVisible()
  await button('Toggle commands').click()
  await expect(terminal.help).toBeHidden()
  await expect(terminal.commandLine).toBeFocused()
  await button('Toggle commands').click()
  await expect(terminal.commandLine).toBeHidden()
  await button('Cycle theme').click()
  await terminal.expectTheme('amber')
})
