import { useLayoutEffect, type ReactNode } from 'react'
import { CrtScreen } from './CrtScreen'
import styles from './CrtGlass.module.css'

interface CrtGlassProps {
  children: ReactNode
}

/**
 * The CRT's glass, filling the window: the visitor is inside the computer, so
 * there is no monitor around it. Shown while the desk experience is switched on.
 */
export function CrtGlass({ children }: CrtGlassProps) {
  // Reach under notches and rounded display corners; the content is padded clear
  // of them. Set here, not in index.html, because CrtMonitor isn't.
  useLayoutEffect(() => {
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
    if (viewport && !viewport.content.includes('viewport-fit')) {
      viewport.content += ', viewport-fit=cover'
    }
  }, [])

  return (
    <div className={styles.glass}>
      <CrtScreen className={styles.screen}>{children}</CrtScreen>
      <div className={styles.edge} aria-hidden="true" />
    </div>
  )
}
