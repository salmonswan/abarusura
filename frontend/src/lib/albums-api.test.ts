import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadAlbum, loadAlbums, loadLatestAlbum, type Album } from './albums-api'

afterEach(() => vi.useRealTimers())

const fileA = '0b4a0c5e-8a5f-4f0e-9a51-6f3b1f0f8c11'
const fileB = '7d2f9e3a-1c4b-4e6d-8f0a-2b3c4d5e6f70'

function row(over: Record<string, unknown> = {}) {
  return {
    id: 4, title: 'Kabalega 7s', kind: 'event', date: '2026-11-28', description: 'Finals day',
    photos: [{ directus_files_id: fileA }, { directus_files_id: fileB }],
    highlights: [{ title: 'Final', url: 'https://youtu.be/dQw4w9WgXcQ' }],
    ...over,
  }
}

const album: Album = {
  id: 4, title: 'Kabalega 7s', kind: 'event', date: '2026-11-28', description: 'Finals day',
  photos: [`https://cms.example.org/album-photos/${fileA}`, `https://cms.example.org/album-photos/${fileB}`],
  highlights: [{ id: 'dQw4w9WgXcQ', title: 'Final', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }],
}

describe('loadAlbums', () => {
  it('requests published albums with explicit fields, newest first and every photo in order', async () => {
    let requested = ''
    let signal: AbortSignal | null | undefined
    const fetchFn: typeof fetch = async (input, init) => {
      requested = String(input)
      signal = init?.signal
      return Response.json({ data: [row()] })
    }
    expect(await loadAlbums(fetchFn, 'https://cms.example.org')).toEqual([album])
    const url = new URL(requested)
    expect(url.origin + url.pathname).toBe('https://cms.example.org/items/albums')
    expect(url.searchParams.get('filter[status][_eq]')).toBe('published')
    expect(url.searchParams.get('fields')).toBe('id,title,kind,date,description,highlights,photos.directus_files_id')
    expect(url.searchParams.get('sort')).toBe('-date,-id')
    expect(url.searchParams.get('limit')).toBe('-1')
    expect(url.searchParams.get('deep[photos][_limit]')).toBe('-1')
    expect(url.searchParams.get('deep[photos][_sort]')).toBe('sort,id')
    expect(signal).toBeInstanceOf(AbortSignal)
  })
  it('keeps the photo order from the response', async () => {
    const albums = await loadAlbums(async () => Response.json({ data: [row({ photos: [{ directus_files_id: fileB }, { directus_files_id: fileA }] })] }), 'https://cms.example.org')
    expect(albums[0]?.photos).toEqual([`https://cms.example.org/album-photos/${fileB}`, `https://cms.example.org/album-photos/${fileA}`])
  })
  it('drops photo rows without a valid file id', async () => {
    const photos = [{ directus_files_id: null }, { directus_files_id: '../../users' }, {}, null, 'x', { directus_files_id: fileA }]
    const albums = await loadAlbums(async () => Response.json({ data: [row({ photos })] }), 'https://cms.example.org')
    expect(albums[0]?.photos).toEqual([`https://cms.example.org/album-photos/${fileA}`])
  })
  it('drops invalid highlight links and keeps valid ones with their video id', async () => {
    const highlights = [
      { title: 'Bad', url: 'javascript:alert(1)' },
      { title: 'Plain http', url: 'http://www.youtube.com/watch?v=dQw4w9WgXcQ' },
      { title: 'Elsewhere', url: 'https://evil.example/watch?v=dQw4w9WgXcQ' },
      { title: 'Empty', url: '' },
      null,
      'https://youtu.be/dQw4w9WgXcQ',
      { title: '  Short  ', url: 'https://www.youtube.com/shorts/a-b_c-d_e-f' },
      { url: 'https://m.youtube.com/watch?v=dQw4w9WgXcQ' },
    ]
    const albums = await loadAlbums(async () => Response.json({ data: [row({ highlights })] }), 'https://cms.example.org')
    expect(albums[0]?.highlights).toEqual([
      { id: 'a-b_c-d_e-f', title: 'Short', url: 'https://www.youtube.com/watch?v=a-b_c-d_e-f' },
      { id: 'dQw4w9WgXcQ', title: null, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    ])
  })
  it('treats missing photos, highlights and description as empty', async () => {
    const albums = await loadAlbums(async () => Response.json({ data: [row({ photos: null, highlights: null, description: undefined })] }), 'https://cms.example.org')
    expect(albums[0]).toMatchObject({ photos: [], highlights: [], description: null })
  })
  it('drops rows without an id, title, known kind or date', async () => {
    const rows = [row({ id: 'x' }), row({ title: '' }), row({ kind: 'party' }), row({ date: null }), null, row({ id: 7, kind: 'match' })]
    const albums = await loadAlbums(async () => Response.json({ data: rows }), 'https://cms.example.org')
    expect(albums.map((item) => item.id)).toEqual([7])
  })
  it.each([0, -1, 1.5, 2147483648, 9007199254740993, '3000000000', '7', NaN, Infinity, null])('drops a row whose id %j is not an integer from 1 to 2147483647', async (id) => {
    const albums = await loadAlbums(async () => Response.json({ data: [row({ id }), row({ id: 2147483647 }), row({ id: 1 })] }), 'https://cms.example.org')
    expect(albums.map((item) => item.id)).toEqual([2147483647, 1])
  })
  it('throws for a failed HTTP response', async () => {
    await expect(loadAlbums(async () => new Response(null, { status: 500 }))).rejects.toThrow()
  })
  it.each([{}, { data: null }, { data: {} }])('throws when data is not an array: %j', async (body) => {
    await expect(loadAlbums(async () => Response.json(body))).rejects.toThrow()
  })
  it('propagates a network error', async () => {
    await expect(loadAlbums(async () => { throw new Error('Network failed') })).rejects.toThrow('Network failed')
  })
  it('aborts a stalled request at ten seconds but not earlier', async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | null | undefined
    const fetchFn: typeof fetch = (_input, init) => {
      const { promise, reject } = Promise.withResolvers<Response>()
      signal = init?.signal
      signal?.addEventListener('abort', () => reject(signal?.reason), { once: true })
      return promise
    }
    const pending = loadAlbums(fetchFn)
    let settled = false
    void pending.then(() => { settled = true }, () => { settled = true })
    const rejection = expect(pending).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(9999)
    expect(settled).toBe(false)
    expect(signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await rejection
    expect(signal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('honours a custom timeout', async () => {
    vi.useFakeTimers()
    const pending = loadAlbums((_input, init) => {
      const { promise, reject } = Promise.withResolvers<Response>()
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
      return promise
    }, 'https://cms.example.org', 25)
    const rejection = expect(pending).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(25)
    await rejection
  })
  it('clears the timer after success and errors', async () => {
    vi.useFakeTimers()
    await loadAlbums(async () => Response.json({ data: [] }))
    expect(vi.getTimerCount()).toBe(0)
    await expect(loadAlbums(async () => { throw new Error('Offline') })).rejects.toThrow()
    expect(vi.getTimerCount()).toBe(0)
    await expect(loadAlbums(async () => new Response(null, { status: 500 }))).rejects.toThrow()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('times out while reading a stalled response body', async () => {
    vi.useFakeTimers()
    const pending = loadAlbums(async (_input, init) => ({
      ok: true,
      json: () => {
        const { promise, reject } = Promise.withResolvers<unknown>()
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
        return promise
      },
    }) as Response)
    const rejection = expect(pending).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(10000)
    await rejection
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('loadAlbum', () => {
  it('requests one published album by id with the same fields and photo order as the list', async () => {
    let requested = ''
    let signal: AbortSignal | null | undefined
    const fetchFn: typeof fetch = async (input, init) => {
      requested = String(input)
      signal = init?.signal
      return Response.json({ data: [row()] })
    }
    expect(await loadAlbum('4', fetchFn, 'https://cms.example.org')).toEqual(album)
    const url = new URL(requested)
    expect(url.origin + url.pathname).toBe('https://cms.example.org/items/albums')
    expect(url.searchParams.get('filter[id][_eq]')).toBe('4')
    expect(url.searchParams.get('filter[status][_eq]')).toBe('published')
    expect(url.searchParams.get('fields')).toBe('id,title,kind,date,description,highlights,photos.directus_files_id')
    expect(url.searchParams.get('limit')).toBe('1')
    expect(url.searchParams.get('deep[photos][_limit]')).toBe('-1')
    expect(url.searchParams.get('deep[photos][_sort]')).toBe('sort,id')
    expect(signal).toBeInstanceOf(AbortSignal)
  })
  it('requests the largest Postgres integer id', async () => {
    let requested = ''
    await loadAlbum('2147483647', async (input) => {
      requested = String(input)
      return Response.json({ data: [] })
    }, 'https://cms.example.org')
    expect(new URL(requested).searchParams.get('filter[id][_eq]')).toBe('2147483647')
  })
  it('returns null when no published album has the id', async () => {
    expect(await loadAlbum('4', async () => Response.json({ data: [] }), 'https://cms.example.org')).toBeNull()
  })
  it('returns null when the row is not the album asked for or is not valid', async () => {
    expect(await loadAlbum('4', async () => Response.json({ data: [row({ id: 5 })] }), 'https://cms.example.org')).toBeNull()
    expect(await loadAlbum('4', async () => Response.json({ data: [row({ title: '' })] }), 'https://cms.example.org')).toBeNull()
  })
  it.each([null, '', '0', '01', '-1', '1.5', 'abc', '2147483648', '9007199254740993'])('makes no request for the id %j', async (id) => {
    const fetchFn = vi.fn<typeof fetch>(async () => Response.json({ data: [row()] }))
    expect(await loadAlbum(id, fetchFn, 'https://cms.example.org')).toBeNull()
    expect(fetchFn).not.toHaveBeenCalled()
  })
  it('throws for a failed HTTP response', async () => {
    await expect(loadAlbum('4', async () => new Response(null, { status: 500 }))).rejects.toThrow()
  })
  it.each([{}, { data: null }, { data: {} }])('throws when data is not an array: %j', async (body) => {
    await expect(loadAlbum('4', async () => Response.json(body))).rejects.toThrow()
  })
  it('aborts a stalled request at ten seconds and clears the timer', async () => {
    vi.useFakeTimers()
    const pending = loadAlbum('4', (_input, init) => {
      const { promise, reject } = Promise.withResolvers<Response>()
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
      return promise
    })
    const rejection = expect(pending).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(10000)
    await rejection
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('loadLatestAlbum', () => {
  it('asks for one published album, newest date first then lowest id, with at most its first photo in staff order', async () => {
    let requested = ''
    let signal: AbortSignal | null | undefined
    const fetchFn: typeof fetch = async (input, init) => {
      requested = String(input)
      signal = init?.signal
      return Response.json({ data: [row({ description: undefined, highlights: undefined, photos: [{ directus_files_id: fileA }] })] })
    }
    expect(await loadLatestAlbum(fetchFn, 'https://cms.example.org')).toEqual({
      id: 4, title: 'Kabalega 7s', kind: 'event', date: '2026-11-28', description: null,
      photos: [`https://cms.example.org/album-photos/${fileA}`], highlights: [],
    })
    const url = new URL(requested)
    expect(url.origin + url.pathname).toBe('https://cms.example.org/items/albums')
    expect(url.searchParams.get('filter[status][_eq]')).toBe('published')
    expect(url.searchParams.get('fields')).toBe('id,title,kind,date,photos.directus_files_id')
    expect(url.searchParams.get('sort')).toBe('-date,id')
    expect(url.searchParams.get('limit')).toBe('1')
    expect(url.searchParams.get('deep[photos][_limit]')).toBe('1')
    expect(url.searchParams.get('deep[photos][_sort]')).toBe('sort,id')
    expect(signal).toBeInstanceOf(AbortSignal)
  })
  it('returns null when there is no published album', async () => {
    expect(await loadLatestAlbum(async () => Response.json({ data: [] }), 'https://cms.example.org')).toBeNull()
  })
  it('returns null when the row is not valid', async () => {
    expect(await loadLatestAlbum(async () => Response.json({ data: [row({ kind: 'party' })] }), 'https://cms.example.org')).toBeNull()
  })
  it('throws for a failed HTTP response', async () => {
    await expect(loadLatestAlbum(async () => new Response(null, { status: 500 }))).rejects.toThrow()
  })
  it.each([{}, { data: null }, { data: {} }])('throws when data is not an array: %j', async (body) => {
    await expect(loadLatestAlbum(async () => Response.json(body))).rejects.toThrow()
  })
  it('aborts a stalled request at ten seconds and clears the timer', async () => {
    vi.useFakeTimers()
    const pending = loadLatestAlbum((_input, init) => {
      const { promise, reject } = Promise.withResolvers<Response>()
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
      return promise
    })
    let settled = false
    void pending.then(() => { settled = true }, () => { settled = true })
    const rejection = expect(pending).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(9999)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await rejection
    expect(vi.getTimerCount()).toBe(0)
  })
})
