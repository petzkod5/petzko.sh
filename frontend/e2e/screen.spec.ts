import path from 'node:path'
import type { Page } from '@playwright/test'
import { build, preview, type InlineConfig } from 'vite'
import { expect, test as base } from './support/fixtures'

// The glass of the computer in the 3D room. Nothing in the site switches it on yet, so this builds
// the page for working on the room, room.html, which the site leaves out.
const test = base.extend({
  baseURL: async ({}, use, testInfo) => {
    const root = path.join(import.meta.dirname, '..')
    const config: InlineConfig = {
      root,
      logLevel: 'error',
      build: { outDir: testInfo.outputPath('room'), rolldownOptions: { input: path.join(root, 'room.html') } },
      preview: { host: '127.0.0.1', port: 0, proxy: {} },
    }
    await build(config)
    const server = await preview(config)
    await use(server.resolvedUrls!.local[0])
    await server.close()
  },
})
test.use({ viewport: { width: 320, height: 240 } })

/** As fractions of the page's width and height. */
type Point = [x: number, y: number]

async function colorsAt(page: Page, points: Point[]) {
  const png = (await page.screenshot()).toString('base64')
  return page.evaluate(
    async ({ png, points }) => {
      const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
      const { width, height } = picture
      const pen = new OffscreenCanvas(width, height).getContext('2d')!
      pen.drawImage(picture, 0, 0)
      return points.map(([x, y]) => [...pen.getImageData(x * width, y * height, 1, 1).data].slice(0, 3))
    },
    { png, points },
  )
}

/** Opens the room from close in front of the glass, to the left, where the window is reflected in it. */
async function lookAtGlass(page: Page, screen: string) {
  await page.goto(`/room.html?at=0.3,1.115,1.11&to=0.5,1.3,1.125&fov=40&${screen}`)
  await expect(page.locator('[data-room=ready] > *')).toHaveCSS('opacity', '1', { timeout: 60_000 })
}

test('the glass mirrors the window while it is off, and shows true colors up close once it is on', async ({ page, backend }) => {
  test.slow()
  // This page has no icon, so the browser asks for the usual one.
  backend.on('GET /favicon.ico', () => ({ status: 204 }))

  await lookAtGlass(page, 'power=0')
  // Above the bright spot: the sun itself makes that one, with or without a reflection of the room.
  const inWindow = Array.from({ length: 24 }, (_, i): Point => [0.5 + 0.025 * (i % 6), 0.15 + 0.05 * Math.floor(i / 6)])
  const [wall, ...window] = (await colorsAt(page, [[0.15, 0.6], ...inWindow])).map(([r, g, b]) => r + g + b)
  expect(wall, 'a dead tube is dark').toBeLessThan(150)
  // 2.8 times as bright, or 1.9 without a reflection, because more light falls on that side.
  expect(window.reduce((sum, light) => sum + light) / window.length / wall).toBeGreaterThan(2.2)

  // Dark, bright, middle and bright: they have to survive the room's film look. Then two spots that
  // would show the reflected window and the sun.
  await lookAtGlass(page, 'power=1&theme=amber&card=colors')
  const [bg, body, secondary, highlight] = [[0x12, 0x0a, 0x02], [0xff, 0xb0, 0x00], [0xb9, 0x74, 0x2a], [0xff, 0xc7, 0x38]]
  const seen = await colorsAt(page, [[0.15, 0.6], [0.39, 0.6], [0.585, 0.6], [0.695, 0.6], [0.54, 0.2], [0.69, 0.4]])
  const furthest = [bg, body, secondary, highlight, secondary, highlight].map((color, i) =>
    Math.max(...color.map((channel, j) => Math.abs(channel - seen[i][j]))),
  )
  expect(Math.max(...furthest), `the theme's colors, but ${JSON.stringify(seen)}`).toBeLessThanOrEqual(3)
})
