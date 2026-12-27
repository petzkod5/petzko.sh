// The page behind room.html, for the dev server only.
//   ?view=desk            one of the views below
//   ?at=x,y,z&to=x,y,z&fov=40   any other view, in Blender's metres
//   ?profile=phone        the phone files
//   ?set=exposure:0.8     try another number from scene.json; repeat for more
//   ?quality=shafts:0     try another setting from quality.ts; repeat for more
//   ?screen=1             the computer's screen, from 0 (off) to 1
//   ?theme=amber          and its color
//   ?play                 draw all the time, not only when something changes
import { invalidate } from '@react-three/fiber'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../theme/theme.css'
import { phosphor } from '../theme/phosphor'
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
const screen = { power: Number(query.get('screen')), color: phosphor() }

function Page() {
  const numbers = (name: string) => query.get(name)?.split(',').map(Number)
  const [state, setState] = useState('loading')
  const [at, to] = [numbers('at'), numbers('to')]
  const [view] = useState(
    at && to ? { position: at, target: to, fov: Number(query.get('fov') ?? 45) } : views[query.get('view') ?? ''],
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
