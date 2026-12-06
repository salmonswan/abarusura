import { directusUrl } from './config'
import { MAX_ALBUM_ID, parseAlbumId } from './gallery'
import { youtubeId } from './youtube'

export interface AlbumHighlight {
  /** The 11-character YouTube video id. */
  id: string
  title: string | null
  /** A canonical https://www.youtube.com/watch link built from the id. */
  url: string
}

export interface Album {
  id: number
  title: string
  kind: 'match' | 'event'
  /** Calendar date, YYYY-MM-DD. */
  date: string
  description: string | null
  /** Web-sized photo URLs on the CMS image route, in the order staff set. */
  photos: string[]
  highlights: AlbumHighlight[]
}

const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const KINDS = new Set(['match', 'event'])

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function photos(value: unknown, base: string): string[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const id = record(item)?.directus_files_id
    return typeof id === 'string' && FILE_ID.test(id) ? [`${base}/album-photos/${id}`] : []
  })
}

function highlights(value: unknown): AlbumHighlight[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const link = record(item)
    const id = youtubeId(link?.url)
    return id === null ? [] : [{ id, title: text(link?.title), url: `https://www.youtube.com/watch?v=${id}` }]
  })
}

function toAlbum(value: unknown, base: string): Album | null {
  const row = record(value)
  if (row === null) return null
  const title = text(row.title)
  if (typeof row.id !== 'number' || !Number.isInteger(row.id) || row.id < 1 || row.id > MAX_ALBUM_ID || title === null || typeof row.kind !== 'string' || !KINDS.has(row.kind) ||
    typeof row.date !== 'string') return null
  return {
    id: row.id,
    title,
    kind: row.kind as Album['kind'],
    date: row.date,
    description: text(row.description),
    photos: photos(row.photos, base),
    highlights: highlights(row.highlights),
  }
}

const FIELDS = 'fields=id,title,kind,date,description,highlights,photos.directus_files_id'
const PHOTO_ORDER = ['deep[photos][_limit]=-1', 'deep[photos][_sort]=sort,id']

async function albumRows(query: string[], fetchFn: typeof fetch, base: string, timeoutMs: number): Promise<Album[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchFn(`${base}/items/albums?${query.join('&')}`, { signal: controller.signal })
    if (!response.ok) throw new Error(`Albums request failed: ${response.status}`)
    const body: unknown = await response.json()
    if (typeof body !== 'object' || body === null || !('data' in body) || !Array.isArray(body.data)) {
      throw new Error('Albums response must contain a data array')
    }
    return body.data.flatMap((row: unknown) => toAlbum(row, base) ?? [])
  } finally {
    clearTimeout(timer)
  }
}

/** Published albums, newest first. Directus hides drafts from the public, and the filter asks for published only. */
export async function loadAlbums(fetchFn: typeof fetch = fetch, base = directusUrl(), timeoutMs = 10_000): Promise<Album[]> {
  return albumRows([FIELDS, 'filter[status][_eq]=published', 'sort=-date,-id', 'limit=-1', ...PHOTO_ORDER], fetchFn, base, timeoutMs)
}

/**
 * The latest published album, or null if none is published. The latest is the one with the
 * newest date; match and event albums count the same, and on a shared date the lower id wins.
 * Drafts are never returned. Only one row and at most its first photo (in staff order) are
 * requested, to keep phone data small.
 */
export async function loadLatestAlbum(fetchFn: typeof fetch = fetch, base = directusUrl(), timeoutMs = 10_000): Promise<Album | null> {
  const albums = await albumRows([
    'fields=id,title,kind,date,photos.directus_files_id', 'filter[status][_eq]=published', 'sort=-date,id', 'limit=1',
    'deep[photos][_limit]=1', 'deep[photos][_sort]=sort,id',
  ], fetchFn, base, timeoutMs)
  return albums[0] ?? null
}

/**
 * One published album by the id from a page address, or null if there is none. An id that is
 * not a whole number from 1 to 2147483647 gives null without a request.
 */
export async function loadAlbum(rawId: unknown, fetchFn: typeof fetch = fetch, base = directusUrl(), timeoutMs = 10_000): Promise<Album | null> {
  const id = parseAlbumId(rawId)
  if (id === null) return null
  const albums = await albumRows([FIELDS, `filter[id][_eq]=${id}`, 'filter[status][_eq]=published', 'limit=1', ...PHOTO_ORDER], fetchFn, base, timeoutMs)
  return albums.find((item) => item.id === id) ?? null
}
