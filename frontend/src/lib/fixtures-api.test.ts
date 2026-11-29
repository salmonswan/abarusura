import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Page, Route } from '@playwright/test'
import { loadFixtures } from './fixtures-api'
import { fixture, stubFixtures } from '../../e2e/support/fixtures-stub'

afterEach(() => vi.useRealTimers())

describe('loadFixtures', () => {
  it('returns the rows and requests every public field with the published filter', async () => {
    const rows = [fixture({ id: 12 })]
    let requested = ''
    let signal: AbortSignal | null | undefined
    const fetchFn: typeof fetch = async (input, init) => {
      requested = String(input)
      signal = init?.signal
      return Response.json({ data: rows })
    }
    expect(await loadFixtures(fetchFn, 'https://cms.example.org')).toEqual(rows)
    const url = new URL(requested)
    expect(url.origin + url.pathname).toBe('https://cms.example.org/items/fixtures')
    expect(url.searchParams.get('filter[status][_eq]')).toBe('published')
    expect(url.searchParams.get('fields')).toBe('id,kickoff,team,opponent,title,home_away,venue,score_for,score_against')
    expect(url.searchParams.get('sort')).toBe('kickoff')
    expect(url.searchParams.get('limit')).toBe('-1')
    expect(signal).toBeInstanceOf(AbortSignal)
  })
  it('throws for a failed HTTP response', async () => {
    await expect(loadFixtures(async () => new Response(null, { status: 500 }))).rejects.toThrow()
  })
  it.each([{}, { data: null }, { data: {} }])('throws when data is not an array: %j', async (body) => {
    await expect(loadFixtures(async () => Response.json(body))).rejects.toThrow()
  })
  it('propagates a network error', async () => {
    await expect(loadFixtures(async () => { throw new Error('Network failed') })).rejects.toThrow('Network failed')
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
    const pending = loadFixtures(fetchFn)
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
    const pending = loadFixtures((_input, init) => {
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
    await loadFixtures(async () => Response.json({ data: [] }))
    expect(vi.getTimerCount()).toBe(0)
    await expect(loadFixtures(async () => { throw new Error('Offline') })).rejects.toThrow()
    expect(vi.getTimerCount()).toBe(0)
    await expect(loadFixtures(async () => new Response(null, { status: 500 }))).rejects.toThrow()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('times out while reading a stalled response body', async () => {
    vi.useFakeTimers()
    const pending = loadFixtures(async (_input, init) => ({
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

function routedPage() {
  let handler: (route: Route) => Promise<void>
  let pattern = ''
  const replies: Parameters<Route['fulfill']>[0][] = []
  const page = {
    route: async (url: string, callback: typeof handler) => { pattern = url; handler = callback },
  } as unknown as Page
  const request = () => handler({ fulfill: async (reply) => { replies.push(reply) } } as Route)
  return { page, request, replies, pattern: () => pattern }
}

describe('fixtures test stub', () => {
  it('provides complete fixture defaults and allows overrides', () => {
    expect(fixture({ id: 9 })).toEqual({
      id: 9, kickoff: '2026-12-06T11:00:00Z', team: 'men', opponent: 'Fort Portal',
      title: null, home_away: 'home', venue: null, score_for: null, score_against: null,
    })
  })
  it('routes fixture requests with JSON and cross-origin headers while counting them', async () => {
    const routed = routedPage()
    const rows = [fixture({ id: 3 })]
    const stub = await stubFixtures(routed.page, rows)
    expect(routed.pattern()).toBe('**/items/fixtures**')
    expect(stub.count).toBe(0)
    await routed.request()
    await routed.request()
    expect(stub.count).toBe(2)
    expect(routed.replies[0]).toMatchObject({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } })
    expect(JSON.parse(routed.replies[0]?.body as string)).toEqual({ data: rows })
  })
  it('uses sequential answers then keeps the last answer', async () => {
    const routed = routedPage()
    await stubFixtures(routed.page, ['error', [fixture({ id: 5 })]])
    await routed.request()
    await routed.request()
    await routed.request()
    expect(routed.replies[0]?.status).toBe(503)
    expect(JSON.parse(routed.replies[1]?.body as string)).toEqual({ data: [fixture({ id: 5 })] })
    expect(routed.replies[2]).toEqual(routed.replies[1])
  })
  it('returns an empty array as a successful empty response', async () => {
    const routed = routedPage()
    await stubFixtures(routed.page, [])
    await routed.request()
    expect(JSON.parse(routed.replies[0]?.body as string)).toEqual({ data: [] })
  })
  it('counts a gated request immediately but fulfils it only after release', async () => {
    const routed = routedPage()
    const { promise: gate, resolve: release } = Promise.withResolvers<void>()
    const stub = await stubFixtures(routed.page, { rows: [fixture({})], gate })
    const pending = routed.request()
    expect(stub.count).toBe(1)
    expect(routed.replies).toEqual([])
    release()
    await pending
    expect(JSON.parse(routed.replies[0]?.body as string)).toEqual({ data: [fixture({})] })
  })
})
