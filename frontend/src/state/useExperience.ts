import { useEffect, useLayoutEffect, useReducer } from 'react'
import { deskExperience } from '@/config'

/**
 * What is on screen. Mirrored to `data-experience` on <html>, which is what the
 * browser tests wait on (see e2e/README.md).
 */
export type ExperienceState = 'splash' | 'assembling' | 'terminal' | 'preview'
type ExperienceEvent = 'booted' | 'assembled' | 'skip' | 'failed'

/**
 * Every way from one state to another. A state ignores the events it doesn't
 * list, so nothing that arrives late can pull a visitor out of the terminal.
 */
const TRANSITIONS: Record<
  ExperienceState,
  Partial<Record<ExperienceEvent, ExperienceState>>
> = {
  splash: { booted: 'assembling', skip: 'terminal' },
  assembling: { assembled: 'terminal', skip: 'terminal' },
  terminal: {},
  preview: { failed: 'terminal' },
}

const SPLASH_MS = 5000 // minimum splash duration
const ASSEMBLE_MS = 1800 // how long the terminal builds itself in
const SKIP_ARMED_MS = 1500 // a stray key in the first moments doesn't skip

/**
 * Where a visit starts. With the switch on there is nothing to sit through, and
 * `/?preview=room` shows the 3D room on its own.
 */
function initialState(): ExperienceState {
  if (deskExperience) {
    const preview = new URLSearchParams(window.location.search).get('preview')
    return preview === 'room' ? 'preview' : 'terminal'
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'terminal'
    : 'splash'
}

/**
 * The experience controller: the only thing that decides what is on screen.
 * Call it once, at the top of the app.
 *
 * - `state` — what to show.
 * - `frame` — what to show it in: the bezelled monitor, or with the switch on,
 *   glass that fills the window. Fixed for the whole visit.
 * - `skip` — go straight to the terminal. Harmless once there.
 * - `fail` — the 3D room can't be shown, so open the terminal instead.
 */
export function useExperience(): {
  state: ExperienceState
  frame: 'monitor' | 'glass'
  skip: () => void
  fail: () => void
} {
  const [state, dispatch] = useReducer(
    (from: ExperienceState, event: ExperienceEvent) => TRANSITIONS[from][event] ?? from,
    null,
    initialState,
  )
  const skip = () => dispatch('skip')
  const fail = () => dispatch('failed')

  // Before paint, so the attribute never disagrees with what is visible.
  useLayoutEffect(() => {
    document.documentElement.dataset.experience = state
  }, [state])

  // The splash ends once it has had its time and the page has loaded.
  useEffect(() => {
    if (state !== 'splash') return
    let waitingFor = 2
    const done = () => {
      if (--waitingFor === 0) dispatch('booted')
    }
    const timer = window.setTimeout(done, SPLASH_MS)
    if (document.readyState === 'complete') done()
    else window.addEventListener('load', done, { once: true })
    return () => {
      clearTimeout(timer)
      window.removeEventListener('load', done)
    }
  }, [state])

  useEffect(() => {
    if (state !== 'assembling') return
    const timer = window.setTimeout(() => dispatch('assembled'), ASSEMBLE_MS)
    return () => clearTimeout(timer)
  }, [state])

  // During the boot, any key or click skips to the terminal.
  const skippable = state === 'splash' || state === 'assembling'
  useEffect(() => {
    if (!skippable) return
    const onInput = () => dispatch('skip')
    const timer = window.setTimeout(() => {
      window.addEventListener('keydown', onInput)
      window.addEventListener('click', onInput)
    }, SKIP_ARMED_MS)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('keydown', onInput)
      window.removeEventListener('click', onInput)
    }
  }, [skippable])

  return { state, frame: deskExperience ? 'glass' : 'monitor', skip, fail }
}
