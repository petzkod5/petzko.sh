import { Vector3, type Texture } from 'three'
import crt from './crt.json'
import { fromBlender } from './lighting'

/** What the old monitor shows. */
export interface Screen {
  /**
   * From 0, a dead tube, to 1, fully lit; anything outside is cut off. The lamps on the monitor,
   * case and keyboard follow it.
   */
  power: number
  /**
   * Fills the picture when there is no image, and lights the desk either way: `#34f08a`,
   * `rgb(52, 240, 138)`, `hsl(147, 86%, 57%)` or a CSS color name. three.js reads it, not the
   * browser, so it needs those commas, and `var(--x)`, `oklch()` and `color-mix()` don't work.
   * theme/phosphor.ts reads a theme's color.
   */
  color: string
  /**
   * Fills the picture instead, 4:3. When its content changes, set `needsUpdate` and call
   * `invalidate`.
   *
   * For a moving picture, leave `colorSpace` as a `CanvasTexture` has it from the start: unset.
   * The glass then reads it as sRGB, like CSS. With `SRGBColorSpace` it looks the same, but one
   * update of 1024x768 pixels took 14 ms instead of 1.3. A canvas made for `willReadFrequently`
   * loses most of that gain.
   */
  image?: Texture
}

export const SCREEN_OFF: Screen = { power: 0, color: '#000' }

/** A screen's power, whatever the caller made of it. */
export const powerOf = ({ power }: Screen) => Math.min(1, Math.max(0, power || 0))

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
 *
 * From afar, the room lights the glass and mirrors itself in it, which shows most in dark colors. As
 * the camera comes closer than `trueColors.fadeFrom`, that fades from a lit picture, and with it the
 * haze, the bloom and the film-like colors. Within `trueColors.within` nothing of it is left: at full
 * power, everything in the picture then has the color CSS would give it, to within 1 of 255 in
 * each channel. With a field of view of 40° or more, that is before the picture can fill a window of
 * any shape. A dead tube never stops mirroring.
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
  /** Distances from the camera to `center`. */
  trueColors: { within: 0.3, fadeFrom: 0.6 },
}
