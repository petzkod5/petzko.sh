import { expect, type Locator, type Page } from '@playwright/test'
import type { ExperienceState } from '@/state/useExperience'

/** The sections on the home screen, in order, with their shortcut letters. */
export const SECTIONS = [
  { name: 'about', key: 'a' },
  { name: 'portfolio', key: 'p' },
  { name: 'blog', key: 'b' },
  { name: 'resume', key: 'r' },
  { name: 'contact', key: 'c' },
  { name: 'stats', key: 's' },
  { name: 'system', key: 'y' },
] as const

/** The themes in the order `t` cycles through them, with their body text color. */
export const THEMES = [
  { name: 'green', text: 'rgb(52, 240, 138)' },
  { name: 'amber', text: 'rgb(255, 176, 0)' },
  { name: 'ibm', text: 'rgb(78, 168, 255)' },
  { name: 'white', text: 'rgb(214, 214, 221)' },
] as const
export type ThemeName = (typeof THEMES)[number]['name']

/**
 * Freeze time; call it before opening the page. From then on time only moves
 * with `page.clock.runFor`, so boot moments are exact and cost nothing. Code
 * loaded on demand may not appear until `page.clock.resume`.
 */
export async function freezeTime(page: Page) {
  await page.clock.install({ time: 0 })
  // The clock runs until this call, so aim well past however long that takes.
  await page.clock.pauseAt(60_000)
}

/** The terminal as a visitor sees and drives it. */
export class Terminal {
  readonly header: Locator
  /** The big panel: the section list, a section, help or the shell. */
  readonly panel: Locator
  readonly footer: Locator
  readonly breadcrumb: Locator
  readonly commandLine: Locator
  readonly shellInput: Locator
  /** The boot splash. */
  readonly splash: Locator
  readonly help: Locator

  constructor(readonly page: Page) {
    this.header = page.getByRole('banner')
    this.panel = page.getByRole('main')
    this.footer = page.getByRole('contentinfo')
    this.breadcrumb = page.getByRole('navigation', { name: 'Navigation stack' })
    this.commandLine = page.getByRole('textbox', { name: 'Command' })
    this.shellInput = page.getByRole('textbox', { name: 'shell input' })
    this.splash = page.getByLabel('Loading', { exact: true })
    this.help = this.panel.getByText('NAVIGATION')
  }

  /** Load the site and wait for a terminal that takes input. */
  async open(path = '/') {
    await this.page.goto(path)
    await this.expectReady()
  }

  /** The terminal is up, and past its "constructing…" build animation. */
  async expectReady() {
    await expect(this.header).toBeVisible()
    await expect(this.footer.getByRole('button').last()).toBeVisible()
  }

  /** What the site says is on screen; the states are listed in the README. */
  async expectExperience(state: ExperienceState, options?: { timeout: number }) {
    await expect(this.page.locator('html')).toHaveAttribute('data-experience', state, options)
  }

  async expectHome() {
    await expect(this.breadcrumb).toHaveText('<home>')
    await expect(this.sectionRows()).toHaveText(
      SECTIONS.map(({ name }) => new RegExp(`^${name}`)),
    )
  }

  /** `name` is on screen, one level below home. */
  async expectSection(name: string) {
    await expect(this.breadcrumb).toHaveText(`<home><${name}>`)
  }

  async expectTheme(name: ThemeName) {
    const theme = THEMES.find((t) => t.name === name)!
    await expect(this.panel).toHaveCSS('color', theme.text)
  }

  /** Press keys one after another, e.g. `press('j', 'j', 'Enter')`. */
  async press(...keys: string[]) {
    for (const key of keys) await this.page.keyboard.press(key)
  }

  /** Run a `:command` the way a visitor would type it. */
  async command(text: string) {
    await this.press(':')
    await expect(this.commandLine).toBeFocused()
    await this.commandLine.pressSequentially(text)
    await this.press('Enter')
    await expect(this.commandLine).toBeHidden()
  }

  /** Run a line in the open shell. */
  async shell(line: string) {
    await expect(this.shellInput).toBeFocused()
    await this.shellInput.pressSequentially(line)
    await this.press('Enter')
  }

  /** The rows of the home screen's section list, without the heading row. */
  sectionRows() {
    return this.panel.getByRole('row').filter({ has: this.page.getByRole('cell') })
  }

  selectedRow() {
    return this.panel.getByRole('row', { selected: true })
  }

  /** The highlighted tile in a grid section, known by its "↵ open/copy" hint. */
  selectedTile() {
    return this.panel.getByRole('listitem').filter({ hasText: '↵' })
  }
}
