// Keep in step with youtubeId() in directus/extensions/album-rules/index.js.
// frontend/e2e/albums.spec.ts checks that both accept and refuse the same links.
const ID = /^[A-Za-z0-9_-]{11}$/
const WATCH_HOSTS = new Set(['www.youtube.com', 'youtube.com', 'm.youtube.com'])

/** Returns the video id of an https YouTube watch, short or youtu.be link, or null. */
export function youtubeId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (text === '' || text.length > 2048) return null
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '' || url.hash !== '') return null
  let id: string | null = null
  if (url.hostname === 'youtu.be') {
    id = /^\/([^/]+)\/?$/.exec(url.pathname)?.[1] ?? null
  } else if (WATCH_HOSTS.has(url.hostname)) {
    if (url.pathname === '/watch') {
      const ids = url.searchParams.getAll('v')
      id = ids.length === 1 ? ids[0]! : null
    } else {
      id = /^\/shorts\/([^/]+)\/?$/.exec(url.pathname)?.[1] ?? null
    }
  }
  return id !== null && ID.test(id) ? id : null
}
