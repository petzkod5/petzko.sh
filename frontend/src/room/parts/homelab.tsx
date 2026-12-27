import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { BufferAttribute, Mesh, MeshBasicMaterial } from 'three'
import type { PartProps } from '../Room'

const GREEN = [0.02, 0.62, 0.08]
const AMBER = [0.9, 0.24, 0.005]
const BLUE = [0.02, 0.2, 1]
const WHITE = [0.62, 0.7, 0.8]

/** Every status light, in the order room/modules/homelab/module.py adds them. `busy` ones blink. */
const LIGHTS: { color: number[]; bright: number; busy?: number }[] = [
  // The switch: link and activity for each of six cables. `busy` is the usual rest in seconds.
  ...[1.6, 4, 2.4, 7, 3, 5].flatMap((busy, port) => [
    { color: port === 3 ? AMBER : GREEN, bright: 2.2 },
    { color: GREEN, bright: 3, busy },
  ]),
  // Two mini PCs: power and disk.
  { color: WHITE, bright: 2.4 },
  { color: AMBER, bright: 3, busy: 3.5 },
  { color: WHITE, bright: 2.4 },
  { color: AMBER, bright: 3, busy: 6 },
  // The NAS: status, network and two disks, which work together.
  { color: BLUE, bright: 3.2 },
  { color: GREEN, bright: 3, busy: 2.8 },
  { color: GREEN, bright: 3, busy: 4.5 },
  { color: GREEN, bright: 3, busy: 4.8 },
]
const DARK = 0.04
/** The shortest time between two changes, in ms. Each one draws the room once. */
const PAUSE = 110

const between = (low: number, high: number) => low + Math.random() * (high - low)

/** The homelab's status lights: short bursts of activity, then a rest, each light on its own. */
export default function Homelab({ module }: PartProps) {
  const invalidate = useThree((state) => state.invalidate)
  const lights = useMemo(() => {
    let mesh: Mesh | undefined
    module.object.traverse((node) => {
      if (node instanceof Mesh && node.material.name === 'status-light') mesh = node
    })
    return mesh!
  }, [module])
  /** Sets the next change going, unless one is already on its way. */
  const plan = useRef(() => {})

  useEffect(() => {
    const plastic = lights.material
    const material = new MeshBasicMaterial({ vertexColors: true })
    lights.material = material
    lights.castShadow = false

    const uv = lights.geometry.getAttribute('uv')
    const colors = new BufferAttribute(new Float32Array(uv.count * 3), 3)
    lights.geometry.setAttribute('color', colors)
    const states = LIGHTS.map(({ busy = Infinity }) => ({ on: true, flickers: 0, next: performance.now() + between(0, busy * 1000) }))
    const paint = () => {
      for (let i = 0; i < uv.count; i++) {
        const id = Math.floor(uv.getX(i) * 64)
        const { color, bright } = LIGHTS[id]
        const level = bright * (states[id].on ? 1 : DARK)
        colors.setXYZ(i, color[0] * level, color[1] * level, color[2] * level)
      }
      colors.needsUpdate = true
      invalidate()
    }

    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    let timer: number | undefined
    const change = () => {
      timer = undefined
      const now = performance.now()
      states.forEach((state, id) => {
        if (state.next > now) return
        if (state.on && state.flickers === 0) state.flickers = Math.ceil(between(1, 5))
        else if (!state.on) state.flickers--
        state.on = !state.on
        const rest = state.on && state.flickers === 0
        state.next = now + (rest ? between(0.6, 2.8) * LIGHTS[id].busy! * 1000 : between(60, state.on ? 320 : 130))
      })
      paint()
    }
    plan.current = () => {
      if (timer !== undefined || still.matches) return
      const next = Math.min(...states.map((state) => state.next))
      timer = window.setTimeout(change, Math.max(PAUSE, next - performance.now()))
    }
    const settle = () => {
      window.clearTimeout(timer)
      timer = undefined
      for (const state of states) Object.assign(state, { on: true, flickers: 0 })
      paint()
    }
    still.addEventListener('change', settle)
    settle()

    return () => {
      plan.current = () => {}
      window.clearTimeout(timer)
      still.removeEventListener('change', settle)
      lights.geometry.deleteAttribute('color')
      lights.material = plastic
      material.dispose()
    }
  }, [lights, invalidate])

  // Only a drawn frame plans the next change, so a slow or hidden page is never asked for more.
  useFrame(() => plan.current())
  return null
}
