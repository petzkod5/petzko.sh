import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// Serves the already-built dist/ for the browser tests. It is separate from
// vite.config.ts because `vite preview` inherits that file's dev proxies, which
// would forward an unstubbed /resume or /api request to a real host.
export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  preview: { host: '127.0.0.1', proxy: {} },
})
