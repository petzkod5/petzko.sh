/** Phones get smaller files; whatever has no phone version is shared. */
export type Profile = 'desktop' | 'phone'

// The URLs of everything ../../../room/build.mjs made, content-hashed by the bundler. Quick
// `npm run preview` builds win over the committed files, but only on the dev server.
const urls: Record<string, string> = {
  ...import.meta.glob<string>('./assets/*/*', { query: '?url&no-inline', import: 'default', eager: true }),
}
if (import.meta.env.DEV) {
  const previews = import.meta.glob<string>('./preview/*/*', { query: '?url&no-inline', import: 'default', eager: true })
  for (const [path, url] of Object.entries(previews)) urls[path.replace('/preview/', '/assets/')] = url
}

/** The URL of a room file such as `desk.glb`, or undefined when there is no such file. */
export function fileUrl(profile: Profile, name: string): string | undefined {
  return urls[`./assets/${profile}/${name}`] ?? urls[`./assets/desktop/${name}`]
}

/** The room's modules: one for every model file. */
export const moduleNames = Object.keys(urls).flatMap((path) => /\/desktop\/(.+)\.glb$/.exec(path)?.[1] ?? [])
