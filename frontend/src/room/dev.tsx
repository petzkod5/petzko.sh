// The page behind room.html, for the dev server only.
//   ?view=desk            one of the views below
//   ?at=x,y,z&to=x,y,z&fov=40   any other view, in Blender's metres
//   ?profile=phone        the phone files
//   ?power=1&theme=amber  switch the monitor on, in a theme's color; &color= any other
//   ?power=1&card         a test card instead, or &card=colors for the theme's colors in four stripes
//   ?set=exposure:0.8     try another number from scene.json; repeat for more
//   ?quality=shafts:0     try another setting from quality.ts; repeat for more
//   ?play                 draw all the time, not only when something changes
import { invalidate } from '@react-three/fiber'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CanvasTexture } from 'three'
import '../theme/theme.css'
import { phosphor } from '../theme/phosphor'
import type { Screen } from './crt'
import { urls } from './files'
import type { View } from './Room'
import scene from './scene.json'

// Quick `npm run preview` builds win over the committed files. Here and not in files.ts, because
// the bundler would copy them into a production build.
const previews = import.meta.glob<string>('./preview/*/*', { query: '?url&no-inline', import: 'default', eager: true })
for (const [path, url] of Object.entries(previews)) urls[path.replace('/preview/', '/assets/')] = url

const views: Record<string, View> = {
  desk: { position: [-0.55, 0.25, 1.25], target: [0.45, 1.45, 0.72], fov: 40 },
  window: { position: [-0.2, -0.2, 1.5], target: [2, 0.45, 1.55], fov: 55 },
  slats: { position: [0.55, 0.75, 1.45], target: [1.0, 1.9, 1.45], fov: 45 },
  seated: { position: [0.45, 0.5, 1.18], target: [0.45, 1.6, 0.95], fov: 50 },
  corner: { position: [0.4, 0.3, 1.5], target: [2, 1.75, 1.7], fov: 50 },
  floor: { position: [-0.9, 0.0, 0.7], target: [0.4, 1.5, 0.3], fov: 45 },
}

const query = new URLSearchParams(location.search)
const quality = Object.fromEntries(
  query.getAll('quality').map((change) => [change.split(':')[0], JSON.parse(change.split(':')[1])]),
)
for (const change of query.getAll('set')) {
  const [path, value] = change.split(':')
  const keys = path.split('.')
  const last = keys.pop()!
  const parent = keys.reduce((at: any, key) => at[key], scene)
  parent[last] = JSON.parse(value)
}
// The room's shaders are written from scene.json, so load them after changing it.
const { default: Room } = await import('./Room')

document.documentElement.dataset.theme = query.get('theme') ?? 'green'

/** Circles and squares, to see whether the picture is stretched or cut off. */
function testCard() {
  const canvas = document.createElement('canvas')
  canvas.width = 1600
  canvas.height = 1200
  const pen = canvas.getContext('2d')!
  pen.fillStyle = '#101418'
  pen.fillRect(0, 0, 1600, 1200)
  pen.strokeStyle = '#7f8c8d'
  for (let x = 0; x <= 1600; x += 100) pen.strokeRect(x, -5, 0, 1210)
  for (let y = 0; y <= 1200; y += 100) pen.strokeRect(-5, y, 1610, 0)
  pen.lineWidth = 6
  pen.strokeStyle = '#fff'
  pen.strokeRect(3, 3, 1594, 1194)
  for (const [x, y, r] of [[800, 600, 500], [150, 150, 100], [1450, 150, 100], [150, 1050, 100], [1450, 1050, 100]]) {
    pen.beginPath()
    pen.arc(x, y, r, 0, 2 * Math.PI)
    pen.stroke()
  }
  pen.fillStyle = '#33ff66'
  pen.font = '64px monospace'
  pen.fillText('TOP LEFT', 300, 180)
  pen.fillText('petzko BIOS v1.96  640K OK', 330, 620)
  return new CanvasTexture(canvas)
}

/** To see whether the glass shows colors as CSS does. */
function stripes() {
  const canvas = document.createElement('canvas')
  const pen = canvas.getContext('2d')!
  const theme = getComputedStyle(document.documentElement)
  for (const [i, name] of ['bg', 'text-body', 'text-secondary', 'highlight'].entries()) {
    pen.fillStyle = theme.getPropertyValue(`--color-${name}`)
    pen.fillRect((i * canvas.width) / 4, 0, canvas.width / 4, canvas.height)
  }
  return new CanvasTexture(canvas)
}

function Page() {
  const numbers = (name: string) => query.get(name)?.split(',').map(Number)
  const [state, setState] = useState('loading')
  const [at, to] = [numbers('at'), numbers('to')]
  const [view] = useState(
    at && to ? { position: at, target: to, fov: Number(query.get('fov') ?? 45) } : views[query.get('view') ?? ''],
  )
  const [screen] = useState<Screen | undefined>(
    () =>
      query.has('power')
        ? {
            power: Number(query.get('power')),
            color: query.get('color') ?? phosphor(),
            image: query.has('card') ? (query.get('card') === 'colors' ? stripes() : testCard()) : undefined,
          }
        : undefined,
  )
  return (
    <div style={{ height: '100%' }} data-room={state}>
      <Room
        profile={query.get('profile') === 'phone' ? 'phone' : 'desktop'}
        view={view}
        quality={quality}
        screen={screen}
        onReady={() => setState('ready')}
        onError={(error) => {
          console.error(error)
          setState('failed')
        }}
      />
    </div>
  )
}

if (query.has('play')) {
  const play = () => {
    invalidate()
    requestAnimationFrame(play)
  }
  play()
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
)
