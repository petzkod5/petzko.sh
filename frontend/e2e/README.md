# Browser tests

[Playwright](https://playwright.dev) tests that drive the production build in Chromium the way a visitor does.

```sh
npx playwright install chromium   # once, and after a Playwright upgrade
npm run test:e2e                  # build, typecheck the tests, run them all
npm run test:e2e -- themes        # only specs whose name matches
npx playwright show-report        # last run's report, with traces of failures
```

`npx playwright test` skips the build and runs against whatever is in `dist/`.

## Layout

| File | Covers |
| --- | --- |
| `boot.spec.ts` | Splash to terminal, skipping, reduced motion |
| `sections.spec.ts` | Every section, by shortcut, click and command; live data; the API being down |
| `shortcuts.spec.ts` | The shortcuts listed in help, the command line, the shell |
| `themes.spec.ts` | All four themes and how they are saved |
| `back.spec.ts` | Browser Back and the on-screen ways back |
| `admin.spec.ts` | Returning from the admin login |
| `environment.spec.ts` | The setup itself: software WebGL 2 and the network guard |
| `support/` | Fixtures, the fake backend, and the `terminal` helper |

## Writing tests

- Import `test` and `expect` from `support/fixtures`. Its `backend` is always on: the page can't reach the real network, and any request nobody stubbed, any file missing from the build, and any uncaught page error fails the test. A test that expects one removes it from `backend.unexpected` or `backend.pageErrors`.
- Change what the site is told through `backend` before opening the page: set `stats`, `content`, `admin`, `runtimeConfig` and so on, or replace a response with `backend.on('GET /api/stats', () => ({ status: 500 }))`. A handler may wait on a promise, which stalls the response.
- Open the site with `terminal.open()`. Reduced motion is the default, so it lands in the terminal without the splash. For the boot, set `reducedMotion: 'no-preference'` and use `freezeTime`, as `boot.spec.ts` does.
- Assert what a visitor sees or does, not class names or component state.
- Never sleep. Wait for something visible, or move the frozen clock.
- When counting bytes, handle worker files separately: `request.sizes()` reported 0 for the 1 MB PDF worker script.
- There are no retries, so a flaky test fails the build. Check a new one with `npx playwright test <spec> --repeat-each=20`.
