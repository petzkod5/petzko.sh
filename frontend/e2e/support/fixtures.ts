import { test as base, expect } from '@playwright/test'
import { Backend } from './backend'
import { Terminal } from './terminal'

interface Fixtures {
  /** The stubbed network. Always on, whether or not a test asks for it. */
  backend: Backend
  terminal: Terminal
}

/**
 * Use this `test` in every spec. It cuts the page off from the real network and
 * fails the test on any unstubbed request or uncaught page error.
 */
export const test = base.extend<Fixtures>({
  backend: [
    async ({ context, baseURL }, use) => {
      const backend = new Backend()
      const errors: string[] = []
      context.on('weberror', (e) => errors.push(String(e.error())))
      await backend.attach(context, baseURL!)

      await use(backend)

      expect(backend.unexpected, 'requests that no stub covers').toEqual([])
      expect(errors, 'uncaught errors in the page').toEqual([])
    },
    { auto: true },
  ],
  terminal: async ({ page }, use) => {
    await use(new Terminal(page))
  },
})

export { expect }
