import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type APIRequestContext } from '@playwright/test'

const base = 'http://localhost:8065'
const credentials = Object.fromEntries(
  readFileSync(new URL('../../directus/.env', import.meta.url), 'utf8')
    .trim().split('\n').map((line) => {
      const separator = line.indexOf('=')
      return [line.slice(0, separator), line.slice(separator + 1)]
    }),
)
const fixtureIds = new Set<number>()
const userIds = new Set<string>()
let admin = ''
const headers = (token: string): Record<string, string> => token ? { Authorization: `Bearer ${token}` } : {}
const fixture = (overrides: Record<string, unknown> = {}) => ({
  status: 'published', kickoff: '2099-12-06T11:00:00Z', team: 'men',
  opponent: 'Access test', home_away: 'home', ...overrides,
})

async function login(request: APIRequestContext, email: string, password: string) {
  const response = await request.post(`${base}/auth/login`, { data: { email, password } })
  expect(response.status()).toBe(200)
  return (await response.json()).data.access_token as string
}

async function createFixture(request: APIRequestContext, token: string, data = fixture()) {
  const response = await request.post(`${base}/items/fixtures`, { headers: headers(token), data })
  if (response.ok()) fixtureIds.add((await response.json()).data.id)
  return response
}

async function staffToken(request: APIRequestContext) {
  const roles = await request.get(`${base}/roles?filter[name][_eq]=Club%20staff`, { headers: headers(admin) })
  expect(roles.status()).toBe(200)
  const rows = (await roles.json()).data
  expect(rows).toHaveLength(1)
  const email = `staff-${randomBytes(12).toString('hex')}@example.org`
  const password = randomBytes(24).toString('hex')
  const response = await request.post(`${base}/users`, { headers: headers(admin), data: { email, password, role: rows[0].id } })
  expect(response.status()).toBe(200)
  const id = (await response.json()).data.id as string
  userIds.add(id)
  return { token: await login(request, email, password), id }
}

async function cleanup(request: APIRequestContext) {
  const failures: string[] = []
  for (const id of fixtureIds) {
    const response = await request.delete(`${base}/items/fixtures/${id}`, { headers: headers(admin) })
    if (response.status() === 204) fixtureIds.delete(id)
    else failures.push(`fixture ${id}: ${response.status()}`)
  }
  for (const id of userIds) {
    const response = await request.delete(`${base}/users/${id}`, { headers: headers(admin) })
    if (response.status() === 204) userIds.delete(id)
    else failures.push(`user ${id}: ${response.status()}`)
  }
  expect(failures, 'Remove every access test row').toEqual([])
}

test.describe.configure({ mode: 'serial' })
test.beforeAll(async ({ request }) => {
  admin = await login(request, credentials.ADMIN_EMAIL, credentials.ADMIN_PASSWORD)
})
test.afterAll(async ({ request }) => { if (admin) await cleanup(request) })

test('public reads only published fixtures', async ({ request }) => {
  try {
    const published = await createFixture(request, admin)
    expect(published.status()).toBe(200)
    const publishedId = (await published.json()).data.id
    const draft = await createFixture(request, admin, fixture({ status: 'draft' }))
    expect(draft.status()).toBe(200)
    const draftId = (await draft.json()).data.id
    const response = await request.get(`${base}/items/fixtures?limit=-1`)
    expect(response.status()).toBe(200)
    const rows = (await response.json()).data as Record<string, unknown>[]
    expect(rows.map((row) => row.id)).toContain(publishedId)
    expect(rows.map((row) => row.id)).not.toContain(draftId)
    expect((await request.get(`${base}/items/fixtures/${draftId}`)).status()).toBe(403)
    const allowed = ['id', 'status', 'kickoff', 'team', 'opponent', 'title', 'home_away', 'venue', 'score_for', 'score_against']
    expect(Object.keys(rows.find((row) => row.id === publishedId)!).sort()).toEqual(allowed.sort())
    const drafts = await request.get(`${base}/items/fixtures?filter[status][_eq]=draft`)
    expect(drafts.status()).toBe(200)
    expect((await drafts.json()).data).toEqual([])
  } finally { await cleanup(request) }
})

test('public metadata cannot probe drafts through GET or SEARCH', async ({ request }) => {
  try {
    const secret = `Draft-${randomBytes(12).toString('hex')}`
    const draft = await createFixture(request, admin, fixture({
      status: 'draft', opponent: secret, venue: secret, title: secret,
      score_for: 987654, score_against: 987653,
    }))
    expect(draft.status()).toBe(200)
    const bracketQuery = await request.get(`${base}/items/fixtures?limit=0&meta=total_count,filter_count&filter[status][_eq]=draft`)
    expect(bracketQuery.status()).toBe(200)
    expect.soft((await bracketQuery.json()).meta, 'Bracket filter metadata must not expose drafts').toBeUndefined()
    const filters = [
      { status: { _eq: 'draft' } }, { opponent: { _eq: secret } },
      { venue: { _eq: secret } }, { title: { _eq: secret } },
      { score_for: { _eq: 987654 } }, { score_against: { _eq: 987653 } },
    ]
    for (const method of ['GET', 'SEARCH']) {
      const probe = async (filter: Record<string, unknown>) => {
        const query = { limit: 0, meta: 'total_count,filter_count', filter }
        const response = method === 'GET'
          ? await request.get(`${base}/items/fixtures?${new URLSearchParams({
            limit: '0', meta: query.meta, filter: JSON.stringify(filter),
          })}`)
          : await request.fetch(`${base}/items/fixtures`, { method, data: { query } })
        expect(response.status()).toBe(200)
        const body = await response.json()
        expect(body.data).toEqual([])
        return body.meta as { total_count?: number; filter_count?: number } | undefined
      }
      const unmatched = await probe({ opponent: { _eq: `Unmatched-${secret}` } })
      for (const filter of filters) {
        const meta = await probe(filter)
        expect.soft(meta?.filter_count, `${method} ${JSON.stringify(filter)}`).toBe(unmatched?.filter_count)
        expect.soft(meta?.total_count, `${method} total count must exclude the sole draft`).toBeUndefined()
      }
    }
  } finally { await cleanup(request) }
})

test('public metadata cannot probe drafts through equivalent collection routes', async ({ request }) => {
  try {
    const secret = `Draft-${randomBytes(12).toString('hex')}`
    const draft = await createFixture(request, admin, fixture({ status: 'draft', opponent: secret }))
    expect(draft.status()).toBe(200)
    // Directus also resolves a trailing slash, an uppercase items mount and a doubled slash.
    for (const path of ['/items/fixtur%65s', '/items/%66ixtures', '/items/fixtures/', '/ITEMS/fixtures', '/items//fixtures']) {
      for (const transport of ['GET', 'SEARCH URL', 'SEARCH body']) {
        const probe = async (opponent: string) => {
          const query = { limit: 0, meta: 'filter_count', filter: { opponent: { _eq: opponent } } }
          const url = `${base}${path}?${new URLSearchParams({
            limit: '0', meta: query.meta, filter: JSON.stringify(query.filter),
          })}`
          const response = transport === 'SEARCH body'
            ? await request.fetch(`${base}${path}`, { method: 'SEARCH', data: { query } })
            : await request.fetch(url, { method: transport === 'GET' ? 'GET' : 'SEARCH', data: {} })
          expect(response.status()).toBe(200)
          const body = await response.json()
          expect(body.data).toEqual([])
          return body.meta?.filter_count as number | undefined
        }
        const unmatched = await probe(`Unmatched-${secret}`)
        expect.soft(await probe(secret), `${transport} ${path}: draft matches must be indistinguishable from non-matches`).toBe(unmatched)
      }
    }
  } finally { await cleanup(request) }
})

test('public GraphQL listings and aggregate counts exclude drafts', async ({ request }) => {
  try {
    const published = await createFixture(request, admin)
    expect(published.status()).toBe(200)
    const publishedId = (await published.json()).data.id
    const draft = await createFixture(request, admin, fixture({ status: 'draft' }))
    expect(draft.status()).toBe(200)
    const draftId = (await draft.json()).data.id
    const response = await request.post(`${base}/graphql`, { data: { query: `{
      fixtures(filter: { id: { _in: [${publishedId}, ${draftId}] } }) { id status }
      fixtures_aggregated(filter: { id: { _in: [${publishedId}, ${draftId}] } }) { count { id } }
      drafts: fixtures_aggregated(filter: { status: { _eq: "draft" } }) { count { id } }
    }` } })
    expect(response.status()).toBe(200)
    const body = await response.json()
    expect(body.errors).toBeUndefined()
    expect(body.data.fixtures).toEqual([{ id: String(publishedId), status: 'published' }])
    expect(Number(body.data.fixtures_aggregated[0].count.id)).toBe(1)
    expect(Number(body.data.drafts[0].count.id)).toBe(0)
  } finally { await cleanup(request) }
})

test('a user without a role cannot read drafts', async ({ request }) => {
  try {
    const published = await createFixture(request, admin)
    expect(published.status()).toBe(200)
    const publishedId = (await published.json()).data.id
    const draft = await createFixture(request, admin, fixture({ status: 'draft' }))
    expect(draft.status()).toBe(200)
    const draftId = (await draft.json()).data.id
    const email = `roleless-${randomBytes(12).toString('hex')}@example.org`
    const password = randomBytes(24).toString('hex')
    const user = await request.post(`${base}/users`, { headers: headers(admin), data: { email, password, role: null } })
    expect(user.status()).toBe(200)
    userIds.add((await user.json()).data.id)
    const token = await login(request, email, password)
    const response = await request.get(`${base}/items/fixtures?limit=-1`, { headers: headers(token) })
    expect(response.status()).toBe(200)
    const ids = (await response.json()).data.map((row: { id: number }) => row.id)
    expect(ids).toContain(publishedId)
    expect(ids).not.toContain(draftId)
    expect((await request.get(`${base}/items/fixtures/${draftId}`, { headers: headers(token) })).status()).toBe(403)
  } finally { await cleanup(request) }
})

test('public cannot write', async ({ request }) => {
  try {
    const response = await createFixture(request, admin)
    expect(response.status()).toBe(200)
    const row = (await response.json()).data
    const created = await createFixture(request, '', fixture())
    expect(created.status()).toBe(403)
    expect((await request.patch(`${base}/items/fixtures/${row.id}`, { data: { opponent: 'Changed' } })).status()).toBe(403)
    const deleted = await request.delete(`${base}/items/fixtures/${row.id}`)
    if (deleted.status() === 204) fixtureIds.delete(row.id)
    expect(deleted.status()).toBe(403)
    const unchanged = await request.get(`${base}/items/fixtures/${row.id}`, { headers: headers(admin) })
    expect(unchanged.status()).toBe(200)
    expect((await unchanged.json()).data).toEqual(row)
  } finally { await cleanup(request) }
})

test('public cannot read users', async ({ request }) => {
  try { expect((await request.get(`${base}/users`)).status()).toBe(403) }
  finally { await cleanup(request) }
})

test('staff can manage fixtures and nothing else', async ({ request }) => {
  try {
    const staff = await staffToken(request)
    const response = await createFixture(request, staff.token)
    expect(response.status()).toBe(200)
    const id = (await response.json()).data.id
    expect((await request.patch(`${base}/items/fixtures/${id}`, { headers: headers(staff.token), data: { opponent: 'Masindi' } })).status()).toBe(200)
    const users = await request.get(`${base}/users`, { headers: headers(staff.token) })
    if (users.status() !== 403) {
      expect(users.status()).toBe(200)
      expect((await users.json()).data.map((user: { id: string }) => user.id)).toEqual([staff.id])
    }
    expect((await request.patch(`${base}/settings`, { headers: headers(staff.token), data: { project_name: 'Access test' } })).status()).toBe(403)
    const deleted = await request.delete(`${base}/items/fixtures/${id}`, { headers: headers(staff.token) })
    if (deleted.status() === 204) fixtureIds.delete(id)
    expect(deleted.status()).toBe(204)
  } finally { await cleanup(request) }
})

test("a men's or women's fixture always has an opponent", async ({ request }) => {
  try {
    const { token } = await staffToken(request)
    const missing = fixture()
    delete (missing as Record<string, unknown>).opponent
    for (const data of [missing, fixture({ team: 'women', opponent: null }), fixture({ opponent: '' }), fixture({ opponent: '   ' })]) {
      const response = await createFixture(request, token, data)
      expect(response.status()).toBe(400)
      const error = (await response.json()).errors[0]
      expect(error.extensions.code).toBe('INVALID_PAYLOAD')
      expect(error.extensions.field).toBe('opponent')
      expect(error.message).toContain('opponent')
    }
    const academyData = fixture({ team: 'academy', title: 'Hoima Schools 7s' })
    delete (academyData as Record<string, unknown>).opponent
    const academy = await createFixture(request, token, academyData)
    expect(academy.status()).toBe(200)
    const academyId = (await academy.json()).data.id
    const men = await createFixture(request, token, fixture({ opponent: 'Masindi' }))
    expect(men.status()).toBe(200)
    const menId = (await men.json()).data.id
    for (const opponent of [null, '']) {
      expect((await request.patch(`${base}/items/fixtures/${menId}`, { headers: headers(token), data: { opponent } })).status()).toBe(400)
    }
    const unchanged = await request.get(`${base}/items/fixtures/${menId}`, { headers: headers(admin) })
    expect((await unchanged.json()).data.opponent).toBe('Masindi')
    expect((await request.patch(`${base}/items/fixtures/${academyId}`, { headers: headers(token), data: { team: 'women' } })).status()).toBe(400)
    expect((await request.patch(`${base}/items/fixtures/${academyId}`, { headers: headers(token), data: { team: 'women', opponent: 'Mbarara' } })).status()).toBe(200)
    expect((await request.patch(`${base}/items/fixtures/${menId}`, { headers: headers(token), data: { score_for: 24, score_against: 12 } })).status()).toBe(200)
    const scored = await request.get(`${base}/items/fixtures/${menId}`, { headers: headers(admin) })
    expect((await scored.json()).data).toMatchObject({ opponent: 'Masindi', score_for: 24, score_against: 12 })
    expect((await createFixture(request, admin, missing)).status()).toBe(400)
  } finally { await cleanup(request) }
})

test('CORS allows only the local site', async ({ request }) => {
  try {
    const local = await request.get(`${base}/server/ping`, { headers: { Origin: 'http://localhost:4173' } })
    expect(local.headers()['access-control-allow-origin']).toBe('http://localhost:4173')
    const foreign = await request.get(`${base}/server/ping`, { headers: { Origin: 'https://example.org' } })
    expect(foreign.headers()['access-control-allow-origin']).toBeUndefined()
  } finally { await cleanup(request) }
})
