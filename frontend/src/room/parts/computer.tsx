import { powerOf } from '../crt'
import type { PartProps } from '../Room'
import { useHardware } from './hardware'

export default function Computer({ module, screen }: PartProps) {
  useHardware(module, powerOf(screen))
  return null
}
