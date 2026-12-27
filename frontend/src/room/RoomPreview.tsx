import { useEffect, useState } from 'react'
import type { Profile } from './files'
import styles from './RoomPreview.module.css'

/**
 * The 3D room on its own, filling the window. This much is in the terminal's
 * bundle; three.js and the room's files are only fetched once it is shown.
 */
export function RoomPreview({ onError }: { onError: () => void }) {
  const [Room, setRoom] = useState<typeof import('./Room').default>()
  const fail = (error: unknown) => {
    console.error(error)
    onError()
  }

  useEffect(() => {
    let open = true
    import('./Room').then(
      (module) => open && setRoom(() => module.default),
      (error) => open && fail(error),
    )
    return () => {
      open = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className={styles.window} role="img" aria-label="A desk by a curtained window at sunset">
      {Room && <Room profile={profile()} onError={fail} />}
    </div>
  )
}

/** Phones, held either way, get the smaller files. */
function profile(): Profile {
  return Math.min(window.screen.width, window.screen.height) < 600 ? 'phone' : 'desktop'
}
