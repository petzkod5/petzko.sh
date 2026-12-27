/** The active theme's phosphor color, which the 3D computer's screen glows in. */
export const phosphor = () =>
  getComputedStyle(document.documentElement).getPropertyValue('--color-text-body').trim()
