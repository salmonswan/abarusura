import { directusUrl } from './config'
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
  if (typeof row.id !== 'number' || title === null || typeof row.kind !== 'string' || !KINDS.has(row.kind) ||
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

/** Published albums, newest first. Directus hides drafts from the public, and the filter asks for published only. */
export async function loadAlbums(fetchFn: typeof fetch = fetch, base = directusUrl(), timeoutMs = 10_000): Promise<Album[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const query = [
      'fields=id,title,kind,date,description,highlights,photos.directus_files_id',
      'filter[status][_eq]=published',
      'sort=-date,-id',
      'limit=-1',
      'deep[photos][_limit]=-1',
      'deep[photos][_sort]=sort,id',
    ].join('&')
    const response = await fetchFn(`${base}/items/albums?${query}`, { signal: controller.signal })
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
