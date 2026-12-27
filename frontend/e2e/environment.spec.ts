import { expect, test } from './support/fixtures'

// These test the test setup itself: if one fails, don't trust the others.

test('WebGL 2 works, in software', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const gl = canvas.getContext('webgl2')
    if (!gl) return 'no WebGL 2 context'

    const program = gl.createProgram()
    const sources = [
      [
        gl.VERTEX_SHADER,
        // The left half of the canvas, from the vertex index alone.
        `#version 300 es
         void main() {
           vec2 unit = vec2(gl_VertexID & 1, gl_VertexID >> 1);
           gl_Position = vec4(unit.x - 1.0, unit.y * 2.0 - 1.0, 0.0, 1.0);
         }`,
      ],
      [
        gl.FRAGMENT_SHADER,
        `#version 300 es
         precision highp float;
         out vec4 color;
         void main() { color = vec4(1.0, 0.0, 1.0, 1.0); }`,
      ],
    ] as const
    for (const [type, source] of sources) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      return `shaders failed: ${gl.getProgramInfoLog(program)}`
    }

    gl.clearColor(0, 0, 1, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(program)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    const pixelAt = (x: number) => {
      const pixel = new Uint8Array(4)
      gl.readPixels(x, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return [...pixel]
    }
    const info = gl.getExtension('WEBGL_debug_renderer_info')!
    return {
      drawn: pixelAt(16),
      cleared: pixelAt(48),
      error: gl.getError(),
      renderer: gl.getParameter(info.UNMASKED_RENDERER_WEBGL) as string,
    }
  })

  expect(result).toEqual({
    drawn: [255, 0, 255, 255],
    cleared: [0, 0, 255, 255],
    error: 0,
    renderer: expect.stringContaining('SwiftShader'),
  })
})

test('unstubbed requests are blocked and recorded', async ({ page, backend, terminal }) => {
  await terminal.open()
  const failures = await page.evaluate(async () => {
    const urls = ['https://example.com/', '/api/unknown', '/resume/unknown.pdf']
    const results = await Promise.allSettled(urls.map((url) => fetch(url)))
    const socket = new WebSocket('wss://example.com/socket')
    await new Promise((closed) => socket.addEventListener('close', closed))
    return results.filter((r) => r.status === 'rejected').length
  })

  expect(failures).toBe(3)
  // Taking them out of the list is what keeps this test from failing.
  expect(backend.unexpected.splice(0).sort()).toEqual([
    'GET /api/unknown',
    'GET /resume/unknown.pdf',
    'GET https://example.com/',
    'WS wss://example.com/socket',
  ])
})

test('missing files and page errors are recorded', async ({ page, backend, terminal }) => {
  await terminal.open()
  await page.evaluate(async () => {
    await fetch('/assets/missing.js')
    setTimeout(() => {
      throw new Error('boom')
    })
  })

  await expect.poll(() => backend.unexpected).toEqual(['404 /assets/missing.js'])
  await expect.poll(() => backend.pageErrors).toEqual(['Error: boom'])
  backend.unexpected.length = 0
  backend.pageErrors.length = 0
})

test('a page load counts one visit', async ({ backend, terminal }) => {
  await terminal.open()
  await expect.poll(() => backend.requests).toContain('POST /api/visit')
  expect(backend.requests.filter((r) => r === 'POST /api/visit')).toHaveLength(1)
})
