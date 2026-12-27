/** Phones get smaller files; whatever has no phone version is shared. */
export type Profile = 'desktop' | 'phone'

/** The URLs of everything ../../../room/build.mjs made, content-hashed by the bundler. */
export const urls: Record<string, string> = {
  ...import.meta.glob<string>('./assets/*/*', { query: '?url&no-inline', import: 'default', eager: true }),
}

/** The URL of a room file such as `desk.glb`, or undefined when there is no such file. */
export function fileUrl(profile: Profile, name: string): string | undefined {
  return urls[`./assets/${profile}/${name}`] ?? urls[`./assets/desktop/${name}`]
}

/** The room's modules: one for every model file. */
export const moduleNames = () =>
  Object.keys(urls).flatMap((path) => /\/desktop\/(.+)\.glb$/.exec(path)?.[1] ?? [])
