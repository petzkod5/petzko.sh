import { useEffect } from 'react'
import { BootSplash } from '@/boot/BootSplash'
import { CrtGlass } from '@/tui/CrtGlass'
import { CrtMonitor } from '@/tui/CrtMonitor'
import { Tui } from '@/tui/Tui'
import { RoomPreview } from '@/room/RoomPreview'
import { useExperience } from '@/state/useExperience'
import { ContentProvider } from '@/state/ContentProvider'
import { PresenceProvider } from '@/state/PresenceProvider'
import { beaconVisit } from '@/api/stats'
import { consoleHint } from '@/lib/easterEgg'

export default function App() {
  const { state, frame, skip, fail } = useExperience()
  const Frame = frame === 'glass' ? CrtGlass : CrtMonitor

  useEffect(() => {
    beaconVisit()
    consoleHint()
  }, [])

  return (
    <ContentProvider>
      <PresenceProvider>
        {state === 'preview' ? (
          <RoomPreview onError={fail} />
        ) : (
          <Frame>
            {state === 'splash' && <BootSplash onSkip={skip} />}
            {state === 'assembling' && <Tui building />}
            {state === 'terminal' && <Tui />}
          </Frame>
        )}
      </PresenceProvider>
    </ContentProvider>
  )
}
