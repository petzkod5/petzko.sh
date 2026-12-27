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
| `experience.spec.ts` | The desk experience switch: on, off, missing, invalid; the full-window terminal |
| `room.spec.ts` | The 3D room preview: where it works, what it downloads, what happens when it can't |
| `screen.spec.ts` | The glass of the computer in the 3D room, off and on. It builds the room's own page, `room.html` |
| `sections.spec.ts` | Every section, by shortcut, click and command; live data; the API being down |
| `shortcuts.spec.ts` | The shortcuts listed in help, the command line, the shell |
| `themes.spec.ts` | All four themes and how they are saved |
| `back.spec.ts` | Browser Back and the on-screen ways back |
| `admin.spec.ts` | Returning from the admin login |
| `environment.spec.ts` | The setup itself: software WebGL 2 and the network guard |
| `support/` | Fixtures, the fake backend, and the `terminal` helper |

## What is on screen

The app says what it is showing in one attribute, `data-experience` on `<html>`. Wait on it with `terminal.expectExperience('terminal')` rather than on a timer.

| Value | On screen |
| --- | --- |
| (absent) | The app hasn't started yet |
| `splash` | The BIOS boot splash. Only with the switch off |
| `assembling` | The terminal building itself in; it takes no input yet. Only with the switch off |
| `terminal` | The terminal, taking input |
| `preview` | The 3D room on its own, or black while it loads. Only at `/?preview=room` with the switch on |

The states and the moves between them are defined in `src/state/useExperience.ts`.

The suite runs with the desk experience off, as the build ships. To test it on, set `backend.runtimeConfig = { deskExperience: 'on' }` before opening the page. `deploy/README.md` says how to switch it on elsewhere.

## Writing tests

- Import `test` and `expect` from `support/fixtures`. Its `backend` is always on: the page can't reach the real network, and any request nobody stubbed, any file missing from the build, and any uncaught page error fails the test. A test that expects one removes it from `backend.unexpected` or `backend.pageErrors`.
- Change what the site is told through `backend` before opening the page: set `stats`, `content`, `admin`, `runtimeConfig` and so on, or replace a response with `backend.on('GET /api/stats', () => ({ status: 500 }))`. A handler may wait on a promise, which stalls the response.
- Open the site with `terminal.open()`. Reduced motion is the default, so it lands in the terminal without the splash. For the boot, set `reducedMotion: 'no-preference'` and use `freezeTime`, as `boot.spec.ts` does.
- Assert what a visitor sees or does, not class names or component state.
- Never sleep. Wait for something visible, or move the frozen clock.
- When counting bytes, handle worker files separately: `request.sizes()` reported 0 for the 1 MB PDF worker script.
- There are no retries, so a flaky test fails the build. Check a new one with `npx playwright test <spec> --repeat-each=20`.
