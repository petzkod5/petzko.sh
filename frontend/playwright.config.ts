import { defineConfig, devices } from '@playwright/test'

const CI = !!process.env.CI

/**
 * Browser tests against the production build. Run them with `npm run test:e2e`,
 * which builds first; see e2e/README.md.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: CI,
  // No retries: a test that only passes on the second go is a broken test, and
  // a retry would hide it.
  retries: 0,
  workers: CI ? '100%' : undefined,
  globalTimeout: CI ? 10 * 60_000 : undefined,
  reporter: CI
    ? [['list'], ['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],

  // The preview server picks any free port and prints it; the capture group
  // below hands it on as E2E_PORT. So checkouts sharing a machine never collide
  // or, worse, test each other's build.
  webServer: {
    command: 'npx vite preview --config e2e/preview.config.ts --port 0',
    wait: { stdout: /http:\/\/127\.0\.0\.1:(?<E2E_PORT>\d+)/ },
    env: { NO_COLOR: '1', FORCE_COLOR: '0' },
  },

  use: {
    baseURL: `http://127.0.0.1:${process.env.E2E_PORT}`,
    trace: 'retain-on-failure',
    // Reduced motion opens the terminal with no splash, so tests start where
    // they mean to. Tests about the boot itself opt back in to motion.
    contextOptions: { reducedMotion: 'reduce' },
    // Service workers would make requests the stubs can't see.
    serviceWorkers: 'block',
  },

  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: [
            // CI has no GPU, and Chromium is dropping its automatic software
            // fallback, so ask for software WebGL by name.
            // https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md
            '--use-gl=angle',
            '--use-angle=swiftshader-webgl',
            '--enable-unsafe-swiftshader',
            // Second line of defence behind the stubs: only the preview server
            // resolves, so nothing can reach a real host.
            '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
          ],
        },
      },
    },
  ],
})
