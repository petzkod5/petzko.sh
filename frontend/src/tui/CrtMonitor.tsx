import type { ReactNode } from 'react'
import { CrtScreen } from './CrtScreen'
import styles from './CrtMonitor.module.css'

interface CrtMonitorProps {
  children: ReactNode
}

/**
 * A faux CRT monitor: a CSS-drawn plastic bezel around the screen. Today's look,
 * shown while the desk experience is switched off.
 */
export function CrtMonitor({ children }: CrtMonitorProps) {
  return (
    <div className={styles.bezel}>
      <CrtScreen className={styles.screen}>{children}</CrtScreen>
      <span className={styles.led} aria-hidden="true" />
      <span className={styles.brand} aria-hidden="true">
        petzko.sh
      </span>
    </div>
  )
}
