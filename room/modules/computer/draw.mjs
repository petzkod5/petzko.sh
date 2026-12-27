// Draws the old computer's own textures: the grain of moulded plastic, and one sheet with
// everything printed on it. See "Textures you draw yourself" in ../../README.md.
import { readFile } from 'node:fs/promises'
import opentype from 'opentype.js'
import sharp from 'sharp'

const json = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'))

/** What the drawings are made from, besides the font. They are drawn again when it changes. */
export const reads = ['print.json', '../keyboard/keys.json']

/** Resolves to the files that sources.json calls `computer/<name>`. */
export default async function draw(sources) {
  const font = (style) => {
    const { buffer, byteOffset, byteLength } = sources[`aileron/Aileron-${style}.otf`]
    return opentype.parse(buffer.slice(byteOffset, byteOffset + byteLength))
  }
  const fonts = { regular: font('Regular'), semi: font('SemiBold'), bold: font('Bold'), badge: font('HeavyItalic') }
  return { ...(await drawPlastic()), 'print.png': await drawPrint(fonts, ...(await Promise.all(reads.map(json)))) }
}

// ---- plastic -------------------------------------------------------------------------------------

/** Fine, even spark-eroded grain, with the marks that hands and years leave in its sheen. */
async function drawPlastic(size = 1024) {
  const random = generator(52)
  const noise = () => Float32Array.from({ length: size * size }, () => random() - 0.5)
  const grain = normalised(difference(blur(noise(), size, 0.7), blur(noise(), size, 1.5)))
  const waves = normalised(blur(noise(), size, 14))
  const height = grain.map((g, i) => 0.075 * g + 0.10 * waves[i])

  const smudges = normalised(blur(noise(), size, 34))
  const patches = normalised(blur(noise(), size, 9))
  const scratches = new Float32Array(size * size)
  for (let n = 0; n < 90; n++) {
    let [x, y, a] = [random() * size, random() * size, random() * Math.PI * 2]
    const [length, depth, bend] = [30 + random() * 160, 0.03 + random() * 0.08, (random() - 0.5) * 0.01]
    for (let k = 0; k < length; k++) {
      x += Math.cos(a)
      y += Math.sin(a)
      a += bend
      scratches[(((y | 0) + size) % size) * size + (((x | 0) + size) % size)] += depth * Math.sin((Math.PI * k) / length)
    }
  }

  // Plastic yellows unevenly, and picks up specks that never quite come off.
  const age = normalised(blur(noise(), size, 48))
  const dirt = Float32Array.from(patches, (v, i) => Math.max(0, 0.5 * v + 0.5 * smudges[i]) * 0.015)
  for (let n = 0; n < 260; n++) {
    const [x, y, r, dark] = [random() * size, random() * size, 0.7 + random() * 1.1, 0.05 + random() * 0.16]
    for (let j = -3; j <= 3; j++) {
      for (let i = -3; i <= 3; i++) {
        const at = (((y | 0) + j + size) % size) * size + (((x | 0) + i + size) % size)
        dirt[at] += dark * Math.exp(-(i * i + j * j) / (r * r))
      }
    }
  }

  const normal = Buffer.alloc(size * size * 3)
  const color = Buffer.alloc(size * size * 3)
  const roughness = Buffer.alloc(size * size)
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)]
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      const n = [at(x - 1, y) - at(x + 1, y), at(x, y + 1) - at(x, y - 1), 1]
      const length = Math.hypot(...n)
      n.forEach((v, c) => (normal[i * 3 + c] = Math.round(127.5 + (127.5 * v) / length)))
      const rough = 0.44 + 0.045 * smudges[i] + 0.026 * patches[i] - 0.02 * grain[i] + scratches[i]
      roughness[i] = Math.round(255 * Math.min(1, Math.max(0, rough)))
      const yellow = Math.min(1, Math.max(0, 0.5 + 0.28 * age[i]))
      ;[0.010, 0.022, 0.055].forEach((loss, c) => (color[i * 3 + c] = Math.round(255 * (1 - loss * yellow - dirt[i]))))
    }
  }
  const png = (data, channels) => sharp(data, { raw: { width: size, height: size, channels } }).png().toBuffer()
  return { 'abs-color.png': await png(color, 3), 'abs-normal.png': await png(normal, 3), 'abs-roughness.png': await png(roughness, 1) }
}

function generator(seed) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A Gaussian blur that wraps around, so that the texture tiles. */
function blur(source, size, sigma) {
  const reach = Math.ceil(sigma * 3)
  const kernel = Array.from({ length: 2 * reach + 1 }, (_, k) => Math.exp(-((k - reach) ** 2) / (2 * sigma * sigma)))
  const sum = kernel.reduce((a, b) => a + b)
  const pass = (from, step, across) => {
    const to = new Float32Array(from.length)
    for (let line = 0; line < size; line++) {
      for (let i = 0; i < size; i++) {
        let value = 0
        for (let k = -reach; k <= reach; k++) value += kernel[k + reach] * from[line * across + ((i + k + size) % size) * step]
        to[line * across + i * step] = value / sum
      }
    }
    return to
  }
  return pass(pass(source, 1, size), size, 1)
}

const difference = (a, b) => a.map((v, i) => v - b[i])

function normalised(values) {
  const deviation = Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / values.length)
  return values.map((v) => v / deviation)
}

// ---- print ---------------------------------------------------------------------------------------

const INK = '#1d1c1a'
const FAINT = '#66635c'

async function drawPrint(fonts, { size, cells }, { keys }) {
  const draw = {
    keys: (_, height) => drawKeys(fonts, keys, cells.keys[2] / 22.5, height),
    chin: () => drawChin(fonts),
    badge: () => drawBadge(fonts),
    'case-controls': () => drawCaseControls(fonts),
    cdrom: () => drawDrive(fonts, 'CD-ROM', '8X'),
    floppy: () => drawDrive(fonts, '', '1.44 MB'),
    'keyboard-brand': () => write(fonts.badge, 'petzko', 8, 62, 64, { fill: FAINT }),
    'label-boot': () => drawLabel(fonts, '#b03a2e', ['BOOT DISK', "DON'T ERASE!"], 1),
    'label-backup': () => drawLabel(fonts, '#2f5f8f', ['MY RESUME', 'BACKUP 2/3'], 2),
    'label-games': () => drawLabel(fonts, '#3f7a56', ['SAVE GAMES', "MAR '96"], 3),
    shutter: () => write(fonts.badge, 'HD', 40, 130, 92, { fill: '#45433f' }) + write(fonts.regular, 'double sided · 135 tpi', 42, 172, 24, { fill: '#45433f' }),
  }
  const body = Object.entries(cells).map(
    ([name, [x, y, width, height]]) => `<svg x="${x}" y="${y}" width="${width}" height="${height}">${draw[name](width, height)}</svg>`,
  )
  return sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="100%" height="100%" fill="#fff"/>${body.join('')}</svg>`),
  )
    .flatten({ background: '#fff' })
    .png()
    .toBuffer()
}

/** Text as outlines, so that it looks the same on every machine. */
function write(font, text, x, y, size, { fill = INK, anchor = 0, spacing = 0, extra = '' } = {}) {
  const options = { letterSpacing: spacing }
  const start = x - anchor * font.getAdvanceWidth(text, size, options)
  return `<path d="${font.getPath(text, start, y, size, options).toPathData(2)}" fill="${fill}" ${extra}/>`
}

const line = (d, width, color = INK) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`

/** Arrows aren't in the font. Each is drawn in a square with sides of 1. */
const SYMBOLS = {
  '←': 'M.95 .5H.08M.36 .22L.08 .5L.36 .78',
  '→': 'M.05 .5H.92M.64 .22L.92 .5L.64 .78',
  '↑': 'M.5 .95V.08M.22 .36L.5 .08L.78 .36',
  '↓': 'M.5 .05V.92M.22 .64L.5 .92L.78 .64',
  '↵': 'M.95 .1V.6H.08M.33 .36L.08 .6L.33 .84',
  '⇧': 'M.5 .06L.95 .5H.7V.94H.3V.5H.05Z',
  '⇥': 'M.02 .5H.84M.58 .24L.84 .5L.58 .76M.97 .18V.82',
}
const symbol = (name, x, y, size, width) =>
  `<g transform="translate(${x} ${y - size}) scale(${size})">${line(SYMBOLS[name], width / size)}</g>`

/** Every key's legend, laid out like the keyboard itself, `unit` pixels to a key. */
function drawKeys(fonts, keys, unit) {
  const mm = unit / 19.05
  const parts = []
  // One line, whose first or last sign may be a symbol. Returns nothing; adds to `parts`.
  const words = (text, x, y, size, font = fonts.regular) => {
    for (const piece of text.split(/([←→↑↓↵⇧⇥])/).filter((s) => s.trim())) {
      if (SYMBOLS[piece]) {
        parts.push(symbol(piece, x, y + size * 0.06, size * 0.86, 0.32 * mm))
        x += size * 1.15
      } else {
        parts.push(write(font, piece.trim(), x, y, size))
        x += font.getAdvanceWidth(piece.trim(), size) + size * 0.35
      }
    }
  }
  for (const [legend, x, y, width, , shade] of keys) {
    // The flat top starts 2.8 mm in from the side and 1.5 mm from the back.
    const [left, top] = [x * unit + 4.2 * mm, y * unit + 3.1 * mm]
    const [first, second] = legend.split('\n')
    if (second === undefined) {
      if (legend.length === 1 && !SYMBOLS[legend]) words(legend, left, top + 3.9 * mm, 5.5 * mm, fonts.semi)
      else if (SYMBOLS[legend]) words(legend, left + 1.2 * mm, top + 6.6 * mm, 5 * mm)
      else words(legend, left, top + (width > 1 ? 5.2 : 3.6) * mm, 3.05 * mm)
    } else if (shade === 'light' && /^[\d.]$/.test(first) && !/^\d$/.test(second)) {
      words(first, left, top + 3.8 * mm, 5.1 * mm, fonts.semi) // number pad
      words(second, left, top + 9 * mm, 2.8 * mm)
    } else if (second.length === 1) {
      words(first, left + 0.2 * mm, top + 3.4 * mm, 4.5 * mm, fonts.semi)
      words(second, left + 0.2 * mm, top + 9.6 * mm, 4.5 * mm, fonts.semi)
    } else {
      words(first, left - 0.3 * mm, top + 3.2 * mm, 2.85 * mm)
      words(second, left - 0.3 * mm, top + 6.7 * mm, 2.85 * mm)
    }
  }
  ;['Num', 'Caps', 'Scroll'].forEach((name, i) => {
    const x = (18.72 + i * 1.32) * unit
    parts.push(write(fonts.regular, name, x, 5.2 * mm, 2.9 * mm), write(fonts.regular, 'Lock', x, 8.8 * mm, 2.9 * mm))
  })
  return parts.join('')
}

/** Under the glass: 5 pixels to a millimetre, with (0, 0) in the middle. */
function drawChin(fonts) {
  const icon = (x, content, y = 7) => `<g transform="translate(${x * 5} ${y * 5})">${content}</g>`
  const sun = Array.from({ length: 8 }, (_, k) => {
    const [c, s] = [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]
    return `M${(6 * c).toFixed(1)} ${(6 * s).toFixed(1)}L${(9.5 * c).toFixed(1)} ${(9.5 * s).toFixed(1)}`
  }).join('')
  return `<g transform="translate(750 125)">
    ${icon(-48, line('M-9 -7H9V7H-9ZM-5 -2.5H5M-5 2.5H2', 1.7))}
    ${icon(-24, `<circle r="3.6" fill="${INK}"/>${line(sun, 1.7)}`)}
    ${icon(0, `<circle r="8" fill="none" stroke="${INK}" stroke-width="1.7"/><path d="M0 -8A8 8 0 0 1 0 8Z" fill="${INK}"/>`)}
    ${icon(24, line('M-10 0H10M-6.5 -3.5L-10 0L-6.5 3.5M6.5 -3.5L10 0L6.5 3.5', 1.7))}
    ${icon(48, line('M0 -9V9M-3.5 -5.5L0 -9L3.5 -5.5M-3.5 5.5L0 9L3.5 5.5', 1.7))}
    ${icon(137, line('M-4 -5.6A7.2 7.2 0 1 0 4 -5.6M0 -9V-1.5', 1.8), 5.6)}
    ${write(fonts.semi, '15MX', -735, 86, 17, { fill: FAINT, spacing: 0.04 })}
    ${write(fonts.regular, 'Color Display', -676, 86, 17, { fill: FAINT })}
  </g>`
}

function drawBadge(fonts) {
  return `<defs>
      <linearGradient id="enamel" x2="0" y2="1"><stop stop-color="#3d5a8c"/><stop offset=".5" stop-color="#24365c"/><stop offset="1" stop-color="#182341"/></linearGradient>
      <linearGradient id="silver" x2="0" y2="1"><stop offset=".2" stop-color="#f2efe6"/><stop offset=".62" stop-color="#cfcbc0"/><stop offset=".9" stop-color="#a5a196"/></linearGradient>
    </defs>
    <rect width="512" height="125" fill="url(#enamel)"/>
    ${write(fonts.badge, 'petzko', 236, 82, 92, { fill: 'url(#silver)', anchor: 0.5, spacing: 0.02 })}
    <path d="M402 70H436L432.500 83H398.500Z" fill="#e2a13a"/>`
}

/** Next to the power and reset buttons: 4 pixels to a millimetre. */
function drawCaseControls(fonts) {
  const label = (text, x, y) => write(fonts.semi, text, x, y, 10.5, { spacing: 0.06 })
  return label('POWER', 176, 64) + label('HDD', 176, 96) + label('RESET', 176, 153)
}

/** On the face of a drive: 4.3 pixels to a millimetre. */
function drawDrive(fonts, name, speed) {
  return name
    ? write(fonts.bold, name, 190, 56, 22, { fill: FAINT, spacing: 0.04 }) + write(fonts.regular, speed, 300, 56, 16, { fill: FAINT, spacing: 0.04 })
    : write(fonts.regular, speed, 82, 78, 13, { fill: FAINT, spacing: 0.04 })
}

/** A stick-on floppy label, filled in with a marker. */
function drawLabel(fonts, color, lines, seed) {
  const random = generator(seed)
  const rules = [210, 290, 370, 450].map((y) => line(`M36 ${y}H604`, 2, '#b9b4a6'))
  const text = lines.map((words, i) => {
    let x = 48 + random() * 14
    return [...words].map((letter) => {
      if (letter === ' ') return (x += 24), ''
      const [d, width] = MARKER[letter]
      const [turn, scale] = [(random() - 0.5) * 7, 9.6 + random() * 1.1]
      const glyph = `<g transform="translate(${x.toFixed(1)} ${(204 + i * 80 - 6 * scale - random() * 4).toFixed(1)}) rotate(${turn.toFixed(1)}) scale(${scale.toFixed(2)})">${line(d, 0.72, '#1d2436')}</g>`
      x += width * scale + 13
      return glyph
    })
  })
  return `<rect width="640" height="500" fill="#efeadb"/><rect width="640" height="104" fill="${color}"/>
    ${write(fonts.badge, 'petzko', 34, 72, 58, { fill: '#f3eee0' })}
    ${write(fonts.semi, '2HD  1.44 MB', 604, 66, 27, { fill: '#f3eee0', anchor: 1, spacing: 0.03 })}
    ${rules.join('')}${text.flat().join('')}`
}

/** Hand lettering: each letter's strokes in a box 6 high, and its width. */
const MARKER = {
  A: ['M0 6L2 0L4 6M.9 4L3.2 3.8', 4],
  B: ['M.2 .1V6M.2 .1C4.6 -.2 4 3 .3 2.9C5.2 2.8 4.8 6.2 .2 6', 4],
  C: ['M3.8 1C2.6 -.6 0 .2 .1 3.1C.2 6.4 2.8 6.6 3.9 4.9', 4],
  D: ['M.3 0V6M0 .1C5 0 5 6 0 6', 4],
  E: ['M3.6 0L.3 .1V6L3.8 5.9M.3 2.9L3 2.8', 3.8],
  G: ['M3.7 1C2.6 -.6 0 .2 .1 3.1C.2 6.6 3.6 6.8 3.7 3.5H2.200', 4],
  I: ['M.5 0V6', 1],
  K: ['M.3 0V6M3.7 0L.4 3.4L3.9 6', 3.9],
  M: ['M0 6L.4 0L2.2 3.8L4 0L4.4 6', 4.4],
  N: ['M.2 6L.3 0L3.6 6L3.8 0', 3.9],
  O: ['M2 0C-.7 0 -.7 6 2 6C4.700 6 4.700 0 2 0', 4],
  P: ['M.3 6V0C4.6 -.2 4.4 3.4 .4 3.3', 3.7],
  R: ['M.3 6V0C4.6 -.2 4.4 3.4 .4 3.3M1.600 3.3L3.9 6', 3.9],
  S: ['M3.6 .8C2 -.8 0 .6 .6 2C1.2 3.2 3.8 3 3.7 4.6C3.5 6.500 1 6.400 .1 5.1', 3.8],
  T: ['M0 .1L4.2 0M2.1 0L2 6', 4.2],
  U: ['M.2 0L.3 4C.5 6.6 3.6 6.6 3.7 4L3.8 0', 3.9],
  V: ['M0 0L1.9 6L4 0', 4],
  Y: ['M0 0L2 3L4 0M2 3L1.900 6', 4],
  2: ['M.3 1.2C1 -.6 3.8 -.3 3.5 1.9C3.2 3.6 1 4.6 .2 6L3.9 5.9', 3.9],
  3: ['M.3 .7C2 -.8 4 .8 3.2 2.1C2.8 2.8 1.8 2.9 1.3 2.9C4.4 2.9 4.4 6 1.9 6.1C1 6.1 .4 5.7 0 5', 3.8],
  6: ['M3.2 0C1 1.4 .2 3 .3 4.4C.5 6.6 3.7 6.4 3.6 4.3C3.5 2.6 .9 2.6 .4 4.2', 3.8],
  9: ['M3.5 2C3.4 4 .3 4 .4 1.9C.5 -.5 3.6 -.5 3.5 2L3.1 6', 3.7],
  '/': ['M0 6.4L2.6 -.4', 2.6],

  '!': ['M.6 0L.5 4M.5 5.8V6', 1],
  "'": ['M.7 0L.5 1.5', 0.8],
}
