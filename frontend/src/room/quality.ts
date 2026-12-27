import type { Profile } from './files'

/**
 * What the room spends on looks. Each setting works without the others and may change while the
 * room is shown, so that a slow device can give them up one at a time.
 */
export interface Quality {
  /** How finely the sun shafts are worked out along each line of sight. 0 leaves them out, and their cost. */
  shafts: number
  /** The resolution of the sun shafts, as a share of the picture's. */
  shaftResolution: number
  /** The picture's resolution, as a share of what the screen and `pixels` allow. */
  resolution: number
  /** The most pixels to draw, however large the screen is. */
  pixels: number
  /** Samples per pixel that keep edges smooth: 4, 2 or 0. */
  antialias: number
  /** The glow around whatever is truly bright. */
  bloom: boolean
  /** Specks of dust in the sun, up to as many as on the desktop. */
  dust: number
  /** The width of the sun's shadow map. It is only redrawn when something moves. */
  shadows: number
  /** How smooth the soft edges of those shadows are, from 8 to 48. */
  shadowSamples: number
}

export const QUALITY: Record<Profile, Quality> = {
  desktop: {
    shafts: 6,
    shaftResolution: 0.5,
    resolution: 1,
    pixels: 2880 * 1620,
    antialias: 4,
    bloom: true,
    dust: 160,
    shadows: 1024,
    shadowSamples: 40,
  },
  phone: {
    shafts: 4,
    shaftResolution: 0.25,
    resolution: 1,
    pixels: 1600 * 740,
    antialias: 4,
    bloom: true,
    dust: 60,
    shadows: 512,
    shadowSamples: 20,
  },
}

/** Canvas pixels per CSS pixel. */
export function pixelRatio({ resolution, pixels }: Quality, width: number, height: number) {
  return Math.min(window.devicePixelRatio, Math.sqrt(pixels / (width * height))) * resolution
}
