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
 * fails the test on any unstubbed request, missing file or uncaught page error.
 * A test that expects one takes it out of `backend.unexpected` or
 * `backend.pageErrors` itself.
 */
export const test = base.extend<Fixtures>({
  backend: [
    async ({ context, baseURL }, use) => {
      const backend = new Backend()
      await backend.attach(context, baseURL!)

      await use(backend)

      expect(backend.unexpected, 'unstubbed requests and missing files').toEqual([])
      expect(backend.pageErrors, 'uncaught errors in the page').toEqual([])
    },
    { auto: true },
  ],
  terminal: async ({ page }, use) => {
    await use(new Terminal(page))
  },
})

export { expect }
