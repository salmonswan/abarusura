import type { Album } from './albums-api'

/** Album ids are Postgres integers, so they never go above this. */
export const MAX_ALBUM_ID = 2147483647

const ALBUM_ID = /^[1-9]\d{0,9}$/
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** The album id in a page address, or null for anything but a whole number from 1 to 2147483647. */
export function parseAlbumId(raw: unknown): number | null {
  if (typeof raw !== 'string' || !ALBUM_ID.test(raw)) return null
  const id = Number(raw)
  return id <= MAX_ALBUM_ID ? id : null
}

export function albumHref(id: number): string {
  return `/gallery/album?id=${id}`
}

/** The small copy of a photo on the CMS photo route. */
export function thumbUrl(photoUrl: string): string {
  return `${photoUrl}?size=thumb`
}

export function kindLabel(kind: Album['kind']): string {
  return kind === 'match' ? 'Match' : 'Event'
}

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Kampala', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
})

/** A YYYY-MM-DD album date as its Kampala calendar day, for example "Sun 6 Dec 2099". Anything else is shown as it is. */
export function albumDate(date: string): string {
  const parts = CALENDAR_DATE.exec(date)
  if (parts === null) return date
  // Noon in Kampala (UTC+3) is the same calendar day there.
  const moment = new Date(`${date}T12:00:00+03:00`)
  if (Number.isNaN(moment.getTime())) return date
  const [, year, month, day] = parts
  const check = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
  if (check.getUTCMonth() !== Number(month) - 1 || check.getUTCDate() !== Number(day)) return date
  return dayFormat.format(moment).replace(',', '')
}

export function photoAlt(n: number, m: number, title: string): string {
  return `Photo ${n} of ${m}, ${title}`
}

/** "Photo N of M", the viewer caption. */
export function photoCaption(n: number, m: number): string {
  return `Photo ${n} of ${m}`
}

/** The web copy of a photo on the CMS photo route (1600px WebP). The original file stays private. */
export function webUrl(photoUrl: string): string {
  return photoUrl
}

/** The index one step on, or null when that would go past either end. The count never wraps. */
export function stepPhoto(index: number, delta: number, count: number): number | null {
  if (delta === 0) return null
  const next = index + delta
  return next >= 0 && next < count ? next : null
}

/** 1 for a left swipe (next photo), -1 for a right swipe (previous photo), 0 for anything else. */
export function swipeStep(dx: number, dy: number, threshold = 50): -1 | 0 | 1 {
  if (Math.abs(dx) < threshold || Math.abs(dx) <= Math.abs(dy)) return 0
  return dx < 0 ? 1 : -1
}

/** The photo shown and the neighbours that exist: the only web copies the viewer loads. */
export function viewerIndexes(index: number, count: number): number[] {
  if (index < 0 || index >= count) return []
  return [index - 1, index, index + 1].filter((i) => i >= 0 && i < count)
}
