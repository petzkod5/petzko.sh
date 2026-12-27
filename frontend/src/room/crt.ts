import { Vector3, type Texture } from 'three'
import crt from './crt.json'
import { fromBlender } from './lighting'

/**
 * What the old monitor shows. At full power, colors come out the way CSS shows them, up to a white
 * of about 245, plus the little light that the room throws on the glass.
 */
export interface Screen {
  /** From 0, a dead tube, to 1, fully lit. The lamps on the monitor, case and keyboard follow it. */
  power: number
  /** Fills the picture when there is no image. Any CSS color. */
  color: string
  /**
   * Fills the picture instead, 4:3. Its color space and flipY are the caller's, as for any
   * three.js texture. When its content changes, set `needsUpdate` and call `invalidate`.
   */
  image?: Texture
}

export const SCREEN_OFF: Screen = { power: 0, color: '#000' }

const tilt = (crt.tilt * Math.PI) / 180
const center = fromBlender(crt.center)
const normal = new Vector3(0, Math.sin(tilt), Math.cos(tilt))

/**
 * The glass of the monitor, in three.js's axes and metres, from the numbers that Blender builds it
 * with. It is a piece of a sphere that bulges towards the viewer.
 *
 * To look at it square on from a distance d, stand at `center + normal * d`, look at `center`, with
 * `up` as the camera's up. The edges of the picture lie further back than its middle, by
 * `radius - sqrt(radius² - x² - y²)` for a point x across and y up: 12 mm at the sides, 7 mm at the
 * top and bottom and 20 mm in the corners. Beyond the picture come a few millimetres of black glass,
 * up to `opening`, and then the bezel, which stands 10 mm in front of `center`.
 */
export const glass = {
  /** The middle of the glass, its foremost point. */
  center,
  /** Out of the screen, towards the viewer. */
  normal,
  up: new Vector3(0, Math.cos(tilt), -Math.sin(tilt)),
  right: new Vector3(1, 0, 0),
  /** Of the sphere, and where its middle is. */
  radius: crt.radius,
  curvatureCenter: center.clone().addScaledVector(normal, -crt.radius),
  /** What lights up: exactly 4:3, with rounded corners. */
  picture: { width: crt.picture[0], height: crt.picture[1], corner: crt.pictureCorner },
  /** All the glass there is to see, measured flat. */
  opening: { width: crt.opening[0], height: crt.opening[1], corner: crt.openingCorner },
}
