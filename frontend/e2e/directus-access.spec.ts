import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { png } from './support/png'

const base = 'http://localhost:8065'
const credentials = Object.fromEntries(
  readFileSync(new URL('../../directus/.env', import.meta.url), 'utf8')
    .trim().split('\n').map((line) => {
      const separator = line.indexOf('=')
      return [line.slice(0, separator), line.slice(separator + 1)]
    }),
)
const fixtureIds = new Set<number>()
const albumIds = new Set<number>()
const fileIds = new Set<string>()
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

async function createAlbum(request: APIRequestContext, token: string, data: Record<string, unknown>) {
  const response = await request.post(`${base}/items/albums`, { headers: headers(token), data: { kind: 'match', date: '2099-12-06', ...data } })
  if (response.ok()) albumIds.add((await response.json()).data.id)
  return response
}

async function uploadFile(request: APIRequestContext, token: string) {
  const name = `access-test-${randomBytes(6).toString('hex')}.png`
  const response = await request.post(`${base}/files`, {
    headers: headers(token), multipart: { title: name, file: { name, mimeType: 'image/png', buffer: png(4, 4) } },
  })
  if (response.ok()) fileIds.add((await response.json()).data.id)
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
  for (const id of albumIds) {
    const response = await request.delete(`${base}/items/albums/${id}`, { headers: headers(admin) })
    if (response.status() === 204) albumIds.delete(id)
    else failures.push(`album ${id}: ${response.status()}`)
  }
  for (const id of fileIds) {
    const response = await request.delete(`${base}/files/${id}`, { headers: headers(admin) })
    if (response.status() === 204) fileIds.delete(id)
    else failures.push(`file ${id}: ${response.status()}`)
  }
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

test('marketplace install and reinstall are refused for visitors and staff', async ({ request }) => {
  async function installedExtensions() {
    const response = await request.get(`${base}/extensions`, { headers: headers(admin) })
    expect(response.status()).toBe(200)
    const { data } = await response.json()
    expect(Array.isArray(data)).toBe(true)
    return data
  }

  try {
    const { token } = await staffToken(request)
    const before = await installedExtensions()
    // Send both required install fields so a missing field cannot cause a false 403.
    // Use generated identifiers so the test never requests a real marketplace package.
    const extension = randomUUID()
    const operations = [
      { action: 'install', data: { extension, version: randomUUID() } },
      { action: 'reinstall', data: { extension } },
    ]
    for (const [role, accessToken] of [['visitor', ''], ['Club staff', token]]) {
      for (const { action, data } of operations) {
        const response = await request.post(`${base}/extensions/registry/${action}`, {
          headers: headers(accessToken), data, maxRedirects: 0,
        })
        expect.soft(response.status(), `${role} must be refused marketplace ${action}`).toBe(403)
      }
    }
    expect(await installedExtensions()).toEqual(before)
  } finally { await cleanup(request) }
})

test('websocket route returns 404 over HTTP', async ({ request }) => {
  const response = await request.get(`${base}/websocket`, { maxRedirects: 0 })
  expect(response.status()).toBe(404)
})

test('public cannot read users', async ({ request }) => {
  try { expect((await request.get(`${base}/users`)).status()).toBe(403) }
  finally { await cleanup(request) }
})

const systemCollections = [
  'permissions', 'roles', 'policies', 'access', 'settings', 'files', 'folders', 'activity',
  'revisions', 'versions', 'comments', 'presets', 'shares', 'flows', 'operations', 'dashboards',
  'panels', 'notifications', 'translations', 'users',
]

test('public cannot read system collections', async ({ request }) => {
  try {
    for (const name of systemCollections) {
      for (const path of [`/${name}`, `/items/directus_${name}`]) {
        const response = await request.get(`${base}${path}`)
        expect.soft([401, 403], `${path} must refuse Public`).toContain(response.status())
        const body = await response.json().catch(() => ({}))
        expect.soft(body, `${path} must return no data to Public`).not.toHaveProperty('data')
      }
    }
  } finally { await cleanup(request) }
})

test('public policy grants only published fixture reads', async ({ request }) => {
  try {
    // The Public policy is the access row with no role and no user, as in abar001-club-policies.
    const access = await request.get(`${base}/access?${new URLSearchParams({
      'filter[role][_null]': 'true', 'filter[user][_null]': 'true', fields: 'policy', limit: '-1',
    })}`, { headers: headers(admin) })
    expect(access.status()).toBe(200)
    const rows = (await access.json()).data as { policy: string }[]
    expect(rows, 'Exactly one Public policy').toHaveLength(1)
    const policyId = rows[0].policy
    const policy = await request.get(`${base}/policies/${policyId}?fields=admin_access,app_access`, { headers: headers(admin) })
    expect(policy.status()).toBe(200)
    expect((await policy.json()).data).toEqual({ admin_access: false, app_access: false })
    const permissions = await request.get(`${base}/permissions?${new URLSearchParams({
      'filter[policy][_eq]': policyId, fields: 'collection,action', limit: '-1',
    })}`, { headers: headers(admin) })
    expect(permissions.status()).toBe(200)
    const granted = ((await permissions.json()).data as { collection: string, action: string }[])
      .sort((a, b) => a.collection === b.collection ? (a.action < b.action ? -1 : 1) : (a.collection < b.collection ? -1 : 1))
    // Album reads are limited to published albums by the album-rules hook, tested below.
    expect(granted, 'Public permissions').toEqual([
      { collection: 'albums', action: 'read' },
      { collection: 'albums_files', action: 'read' },
      { collection: 'fixtures', action: 'read' },
    ])
  } finally { await cleanup(request) }
})

test('public GraphQL cannot read system collections', async ({ request }) => {
  try {
    const queries: Record<string, string> = {
      roles: '{ roles { id } }', policies: '{ policies { id } }', permissions: '{ permissions { id } }',
      settings: '{ settings { id } }', files: '{ files { id } }', activity: '{ activity { id } }',
      revisions: '{ revisions { id } }', users: '{ users { id } }',
      users_aggregated: '{ users_aggregated { count { id } } }',
    }
    // One request per field, so a field that becomes readable is not hidden by another field's error.
    for (const [field, query] of Object.entries(queries)) {
      const response = await request.post(`${base}/graphql/system`, { data: { query } })
      const body = await response.json()
      expect.soft(body.errors, `GraphQL system ${field} must be refused`).toBeDefined()
      expect.soft(body.data?.[field] ?? null, `GraphQL system ${field} must return no data`).toBeNull()
    }
  } finally { await cleanup(request) }
})

async function publishedAndDraft(request: APIRequestContext) {
  const secret = `Draft-${randomBytes(12).toString('hex')}`
  const published = await createFixture(request, admin)
  expect(published.status()).toBe(200)
  const draft = await createFixture(request, admin, fixture({ status: 'draft', opponent: secret }))
  expect(draft.status()).toBe(200)
  return { secret, publishedId: (await published.json()).data.id as number, draftId: (await draft.json()).data.id as number }
}

test('public REST aggregates exclude drafts', async ({ request }) => {
  try {
    const { secret, publishedId, draftId } = await publishedAndDraft(request)
    const both = { id: { _in: [publishedId, draftId] } }
    // Id filters keep other rows in the database out of the counts.
    const read = async (method: string, query: Record<string, unknown>) => {
      const response = method === 'GET'
        ? await request.get(`${base}/items/fixtures?${new URLSearchParams(Object.fromEntries(
          Object.entries(query).map(([key, value]) => [key, Array.isArray(value) ? value.join(',') : JSON.stringify(value)]),
        ))}`)
        : await request.fetch(`${base}/items/fixtures`, { method, data: { query } })
      expect(response.status(), `${method} ${JSON.stringify(query)}`).toBe(200)
      return (await response.json()).data as Record<string, Record<string, unknown> | unknown>[]
    }
    for (const method of ['GET', 'SEARCH']) {
      const count = await read(method, { aggregate: { count: ['*'] }, filter: both })
      expect(Number((count[0] as { count: unknown }).count), `${method} count`).toBe(1)
      const distinct = await read(method, { aggregate: { countDistinct: ['id'] }, filter: both })
      expect(Number((distinct[0] as { countDistinct: { id: unknown } }).countDistinct.id), `${method} countDistinct`).toBe(1)
      const groups = await read(method, { aggregate: { count: ['*'] }, groupBy: ['status'], filter: both }) as { status: string, count: unknown }[]
      expect(groups.map((group) => group.status), `${method} groupBy status`).toEqual(['published'])
      expect(Number(groups[0].count)).toBe(1)
      const unmatched = await read(method, { aggregate: { count: ['*'] }, filter: { opponent: { _eq: `Unmatched-${secret}` } } })
      expect(Number((unmatched[0] as { count: unknown }).count)).toBe(0)
      for (const filter of [{ status: { _eq: 'draft' } }, { opponent: { _eq: secret } }, { id: { _eq: draftId } }]) {
        const probe = await read(method, { aggregate: { count: ['*'] }, filter })
        expect(Number((probe[0] as { count: unknown }).count), `${method} ${JSON.stringify(filter)}`).toBe(0)
      }
    }
  } finally { await cleanup(request) }
})

test('public GraphQL groupBy excludes drafts', async ({ request }) => {
  try {
    const { publishedId, draftId } = await publishedAndDraft(request)
    const response = await request.post(`${base}/graphql`, { data: { query: `{
      groups: fixtures_aggregated(groupBy: ["status"], filter: { id: { _in: [${publishedId}, ${draftId}] } }) {
        group count { id }
      }
      distinct: fixtures_aggregated(filter: { id: { _in: [${publishedId}, ${draftId}] } }) { countDistinct { id } }
    }` } })
    expect(response.status()).toBe(200)
    const body = await response.json()
    expect(body.errors).toBeUndefined()
    const groups = body.data.groups as { group: { status: string }, count: { id: unknown } }[]
    expect(groups.map((group) => group.group.status)).toEqual(['published'])
    expect(Number(groups[0].count.id)).toBe(1)
    expect(Number(body.data.distinct[0].countDistinct.id)).toBe(1)
    // A draft by id is refused (FORBIDDEN) with null data, the same as a missing id.
    const byId = await request.post(`${base}/graphql`, { data: { query: `{ draft: fixtures_by_id(id: ${draftId}) { id opponent } }` } })
    const byIdBody = await byId.json()
    expect(byIdBody.data?.draft ?? null).toBeNull()
    expect(byIdBody.errors?.[0]?.extensions?.code).toBe('FORBIDDEN')
  } finally { await cleanup(request) }
})

// Public routes in Directus 12.7.0 that take aggregate, groupBy or meta for fixtures:
// GET and SEARCH /items/fixtures (and the path variants tested above), /items/fixtures/:id, and /graphql.
// /graphql/system holds no fixtures, MCP and websockets are off, and /utils/export needs a files create
// permission that Public lacks to save its output.
test('public meta=* returns no count metadata', async ({ request }) => {
  try {
    const { publishedId, draftId } = await publishedAndDraft(request)
    const filter = { id: { _in: [publishedId, draftId] } }
    for (const path of ['/items/fixtures', '/items/fixtures/']) {
      for (const method of ['GET', 'SEARCH']) {
        const response = method === 'GET'
          ? await request.get(`${base}${path}?${new URLSearchParams({ meta: '*', filter: JSON.stringify(filter) })}`)
          : await request.fetch(`${base}${path}`, { method, data: { query: { meta: '*', filter } } })
        expect(response.status(), `${method} ${path}`).toBe(200)
        const body = await response.json()
        expect(body.data.map((row: { id: number }) => row.id), `${method} ${path}`).toEqual([publishedId])
        expect.soft(body.meta, `${method} ${path} meta=* must not return metadata`).toBeUndefined()
      }
    }
    const single = await request.get(`${base}/items/fixtures/${publishedId}?meta=*`)
    expect(single.status()).toBe(200)
    expect.soft((await single.json()).meta, 'Single item meta=*').toBeUndefined()
  } finally { await cleanup(request) }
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

async function publishedAndDraftAlbums(request: APIRequestContext) {
  const secret = `Draft-${randomBytes(12).toString('hex')}`
  const publishedFile = await uploadFile(request, admin)
  expect(publishedFile.status()).toBe(200)
  const draftFile = await uploadFile(request, admin)
  expect(draftFile.status()).toBe(200)
  const fileP = (await publishedFile.json()).data.id as string
  const fileD = (await draftFile.json()).data.id as string
  const published = await createAlbum(request, admin, { status: 'published', title: 'Access test album', photos: [{ directus_files_id: fileP, sort: 1 }] })
  expect(published.status()).toBe(200)
  const draft = await createAlbum(request, admin, {
    status: 'draft', title: secret, description: secret,
    highlights: [{ title: secret, url: 'https://youtu.be/dQw4w9WgXcQ' }],
    photos: [{ directus_files_id: fileD, sort: 1 }],
  })
  expect(draft.status()).toBe(200)
  const publishedId = (await published.json()).data.id as number
  const draftId = (await draft.json()).data.id as number
  const links = await request.get(`${base}/items/albums_files?${new URLSearchParams({
    filter: JSON.stringify({ albums_id: { _in: [publishedId, draftId] } }), fields: 'id,albums_id',
  })}`, { headers: headers(admin) })
  const rows = (await links.json()).data as { id: number, albums_id: number }[]
  return {
    secret, fileP, fileD, publishedId, draftId,
    publishedLink: rows.find((row) => row.albums_id === publishedId)!.id,
    draftLink: rows.find((row) => row.albums_id === draftId)!.id,
  }
}

test('public reads only published albums and their photo links', async ({ request }) => {
  try {
    const { secret, fileD, publishedId, draftId, publishedLink, draftLink } = await publishedAndDraftAlbums(request)
    const albums = await request.get(`${base}/items/albums?limit=-1`)
    expect(albums.status()).toBe(200)
    const albumRows = (await albums.json()).data as { id: number }[]
    expect(albumRows.map((row) => row.id)).toContain(publishedId)
    expect(albumRows.map((row) => row.id)).not.toContain(draftId)
    expect((await request.get(`${base}/items/albums/${draftId}`)).status()).toBe(403)
    const drafts = await request.get(`${base}/items/albums?filter[status][_eq]=draft`)
    expect((await drafts.json()).data).toEqual([])
    const links = await request.get(`${base}/items/albums_files?limit=-1`)
    expect(links.status()).toBe(200)
    const linkRows = (await links.json()).data as { id: number }[]
    expect(linkRows.map((row) => row.id)).toContain(publishedLink)
    expect(linkRows.map((row) => row.id)).not.toContain(draftLink)
    expect((await request.get(`${base}/items/albums_files/${draftLink}`)).status()).toBe(403)
    // Nested reads and relational filters must not reach the draft album, its photo links or any file record.
    const nested = [
      '/items/albums?limit=-1&fields=*,photos.*,photos.albums_id.*,photos.albums_id.photos.*',
      `/items/albums?limit=-1&filter[photos][directus_files_id][_eq]=${fileD}`,
      '/items/albums_files?limit=-1&fields=*,albums_id.*,albums_id.photos.*',
      `/items/albums_files?limit=-1&filter[albums_id][title][_eq]=${secret}`,
      `/items/albums_files?limit=-1&filter[directus_files_id][_eq]=${fileD}`,
      `/items/albums/${publishedId}?fields=*,photos.*,photos.albums_id.*`,
    ]
    for (const path of nested) {
      const response = await request.get(`${base}${path}`)
      expect(response.status(), path).toBe(200)
      const text = await response.text()
      expect(text, `${path} must not reveal the draft`).not.toContain(secret)
      expect(text, `${path} must not reveal the draft photo`).not.toContain(fileD)
    }
    for (const path of [
      '/items/albums?fields=photos.directus_files_id.*', '/items/albums_files?fields=directus_files_id.*',
      `/items/albums/${publishedId}?fields=photos.directus_files_id.filename_disk`,
      '/items/albums_files?fields=directus_files_id.filename_disk',
    ]) {
      // Directus 12.7.0 drops fields Public may not read from nested selections (checked: 200 with
      // only the junction id). Either a refusal or a response without any file record is acceptable.
      const response = await request.get(`${base}${path}`)
      expect.soft([200, 403], path).toContain(response.status())
      const text = await response.text()
      for (const key of ['filename_disk', 'filename_download', 'storage', 'filesize', 'uploaded_by']) {
        expect.soft(text, `${path} must not return file records to Public`).not.toContain(`"${key}"`)
      }
    }
  } finally { await cleanup(request) }
})

test('public metadata cannot probe draft albums or their photo links', async ({ request }) => {
  try {
    const { secret } = await publishedAndDraftAlbums(request)
    const probes: [string, Record<string, unknown>, Record<string, unknown>][] = [
      ['albums', { title: { _eq: secret } }, { title: { _eq: `Unmatched-${secret}` } }],
      ['albums_files', { albums_id: { title: { _eq: secret } } }, { albums_id: { title: { _eq: `Unmatched-${secret}` } } }],
    ]
    for (const [collection, match, unmatched] of probes) {
      const paths = [`/items/${collection}`, `/items/%61${collection.slice(1)}`, `/items/${collection}/`, `/ITEMS/${collection}`, `/items//${collection}`]
      for (const path of paths) {
        for (const transport of ['GET', 'SEARCH URL', 'SEARCH body']) {
          for (const meta of ['total_count,filter_count', '*']) {
            const probe = async (filter: Record<string, unknown>) => {
              const query = { limit: 0, meta, filter }
              const url = `${base}${path}?${new URLSearchParams({ limit: '0', meta, filter: JSON.stringify(filter) })}`
              const response = transport === 'SEARCH body'
                ? await request.fetch(`${base}${path}`, { method: 'SEARCH', data: { query } })
                : await request.fetch(url, { method: transport === 'GET' ? 'GET' : 'SEARCH', data: {} })
              expect(response.status(), `${transport} ${path}`).toBe(200)
              const body = await response.json()
              expect(body.data).toEqual([])
              return body.meta
            }
            const label = `${transport} ${path} meta=${meta}`
            expect.soft(await probe(match), `${label}: no metadata`).toBeUndefined()
            expect.soft(await probe(unmatched), `${label}: no metadata`).toBeUndefined()
          }
        }
      }
    }
  } finally { await cleanup(request) }
})

test('public aggregates and GraphQL exclude draft albums and their photo links', async ({ request }) => {
  try {
    const { secret, publishedId, draftId, publishedLink, draftLink } = await publishedAndDraftAlbums(request)
    const albums = { id: { _in: [publishedId, draftId] } }
    const links = { id: { _in: [publishedLink, draftLink] } }
    const read = async (method: string, collection: string, query: Record<string, unknown>) => {
      const response = method === 'GET'
        ? await request.get(`${base}/items/${collection}?${new URLSearchParams(Object.fromEntries(
          Object.entries(query).map(([key, value]) => [key, Array.isArray(value) ? value.join(',') : JSON.stringify(value)]),
        ))}`)
        : await request.fetch(`${base}/items/${collection}`, { method, data: { query } })
      expect(response.status(), `${method} ${collection} ${JSON.stringify(query)}`).toBe(200)
      return (await response.json()).data as Record<string, unknown>[]
    }
    for (const method of ['GET', 'SEARCH']) {
      for (const [collection, filter] of [['albums', albums], ['albums_files', links]] as const) {
        const count = await read(method, collection, { aggregate: { count: ['*'] }, filter })
        expect(Number(count[0]!.count), `${method} ${collection} count`).toBe(1)
        const distinct = await read(method, collection, { aggregate: { countDistinct: ['id'] }, filter })
        expect(Number((distinct[0]!.countDistinct as { id: unknown }).id), `${method} ${collection} countDistinct`).toBe(1)
      }
      const groups = await read(method, 'albums', { aggregate: { count: ['*'] }, groupBy: ['status'], filter: albums })
      expect(groups.map((group) => group.status), `${method} groupBy status`).toEqual(['published'])
      const linkGroups = await read(method, 'albums_files', { aggregate: { count: ['*'] }, groupBy: ['albums_id'], filter: links })
      expect(linkGroups.map((group) => group.albums_id), `${method} groupBy albums_id`).toEqual([publishedId])
      for (const filter of [{ status: { _eq: 'draft' } }, { title: { _eq: secret } }, { id: { _eq: draftId } }]) {
        const probe = await read(method, 'albums', { aggregate: { count: ['*'] }, filter })
        expect(Number(probe[0]!.count), `${method} ${JSON.stringify(filter)}`).toBe(0)
      }
      const linkProbe = await read(method, 'albums_files', { aggregate: { count: ['*'] }, filter: { albums_id: { _eq: draftId } } })
      expect(Number(linkProbe[0]!.count)).toBe(0)
    }
    const response = await request.post(`${base}/graphql`, { data: { query: `{
      albums(filter: { id: { _in: [${publishedId}, ${draftId}] } }) { id status photos { id directus_files_id } }
      albums_aggregated(filter: { id: { _in: [${publishedId}, ${draftId}] } }) { count { id } }
      drafts: albums_aggregated(filter: { status: { _eq: "draft" } }) { count { id } }
      groups: albums_aggregated(groupBy: ["status"], filter: { id: { _in: [${publishedId}, ${draftId}] } }) { group count { id } }
      albums_files(filter: { id: { _in: [${publishedLink}, ${draftLink}] } }) { id albums_id { id title } }
      links: albums_files_aggregated(filter: { id: { _in: [${publishedLink}, ${draftLink}] } }) { count { id } }
    }` } })
    expect(response.status()).toBe(200)
    const body = await response.json()
    expect(body.errors).toBeUndefined()
    expect(body.data.albums.map((row: { id: string }) => row.id)).toEqual([String(publishedId)])
    expect(Number(body.data.albums_aggregated[0].count.id)).toBe(1)
    expect(Number(body.data.drafts[0].count.id)).toBe(0)
    expect(body.data.groups.map((group: { group: { status: string } }) => group.group.status)).toEqual(['published'])
    expect(body.data.albums_files.map((row: { id: string }) => row.id)).toEqual([String(publishedLink)])
    expect(Number(body.data.links[0].count.id)).toBe(1)
    expect(JSON.stringify(body)).not.toContain(secret)
    for (const query of [
      `{ draft: albums_by_id(id: ${draftId}) { id title } }`,
      `{ draft: albums_files_by_id(id: ${draftLink}) { id directus_files_id } }`,
    ]) {
      const byId = await (await request.post(`${base}/graphql`, { data: { query } })).json()
      expect(byId.data?.draft ?? null, query).toBeNull()
      expect(byId.errors?.[0]?.extensions?.code, query).toBe('FORBIDDEN')
    }
  } finally { await cleanup(request) }
})

test('a user without a role cannot read draft albums or their photo links', async ({ request }) => {
  try {
    const { publishedId, draftId, publishedLink, draftLink } = await publishedAndDraftAlbums(request)
    const email = `roleless-${randomBytes(12).toString('hex')}@example.org`
    const password = randomBytes(24).toString('hex')
    const user = await request.post(`${base}/users`, { headers: headers(admin), data: { email, password, role: null } })
    expect(user.status()).toBe(200)
    userIds.add((await user.json()).data.id)
    const token = await login(request, email, password)
    const albums = await request.get(`${base}/items/albums?limit=-1`, { headers: headers(token) })
    const ids = (await albums.json()).data.map((row: { id: number }) => row.id)
    expect(ids).toContain(publishedId)
    expect(ids).not.toContain(draftId)
    const links = await request.get(`${base}/items/albums_files?limit=-1`, { headers: headers(token) })
    const linkIds = (await links.json()).data.map((row: { id: number }) => row.id)
    expect(linkIds).toContain(publishedLink)
    expect(linkIds).not.toContain(draftLink)
    expect((await request.get(`${base}/items/albums/${draftId}`, { headers: headers(token) })).status()).toBe(403)
    expect((await request.get(`${base}/items/albums_files/${draftLink}`, { headers: headers(token) })).status()).toBe(403)
    const meta = await request.get(`${base}/items/albums?meta=*`, { headers: headers(token) })
    expect((await meta.json()).meta).toBeUndefined()
  } finally { await cleanup(request) }
})

test('staff can manage albums and files but not settings, users or access', async ({ request }) => {
  try {
    const staff = await staffToken(request)
    const file = await uploadFile(request, staff.token)
    expect(file.status()).toBe(200)
    const fileId = (await file.json()).data.id as string
    expect((await request.get(`${base}/files/${fileId}`, { headers: headers(staff.token) })).status()).toBe(200)
    expect((await request.patch(`${base}/files/${fileId}`, { headers: headers(staff.token), data: { title: 'Renamed photo' } })).status()).toBe(200)
    expect((await request.get(`${base}/folders`, { headers: headers(staff.token) })).status()).toBe(200)
    expect((await request.post(`${base}/folders`, { headers: headers(staff.token), data: { name: 'Access test' } })).status()).toBe(403)
    const created = await createAlbum(request, staff.token, { title: 'Staff album' })
    expect(created.status()).toBe(200)
    const albumId = (await created.json()).data.id as number
    const link = await request.post(`${base}/items/albums_files`, { headers: headers(staff.token), data: { albums_id: albumId, directus_files_id: fileId, sort: 1 } })
    expect(link.status()).toBe(200)
    const linkId = (await link.json()).data.id as number
    expect((await request.get(`${base}/items/albums_files/${linkId}`, { headers: headers(staff.token) })).status()).toBe(200)
    expect((await request.patch(`${base}/items/albums_files/${linkId}`, { headers: headers(staff.token), data: { sort: 2 } })).status()).toBe(200)
    expect((await request.delete(`${base}/items/albums_files/${linkId}`, { headers: headers(staff.token) })).status()).toBe(204)
    const deletedAlbum = await request.delete(`${base}/items/albums/${albumId}`, { headers: headers(staff.token) })
    if (deletedAlbum.status() === 204) albumIds.delete(albumId)
    expect(deletedAlbum.status()).toBe(204)
    const deletedFile = await request.delete(`${base}/files/${fileId}`, { headers: headers(staff.token) })
    if (deletedFile.status() === 204) fileIds.delete(fileId)
    expect(deletedFile.status()).toBe(204)
    expect((await request.patch(`${base}/settings`, { headers: headers(staff.token), data: { project_name: 'Access test' } })).status()).toBe(403)
    const users = await request.get(`${base}/users`, { headers: headers(staff.token) })
    if (users.status() !== 403) {
      expect(users.status()).toBe(200)
      expect((await users.json()).data.map((user: { id: string }) => user.id)).toEqual([staff.id])
    }
    expect((await request.patch(`${base}/users/${staff.id}`, { headers: headers(staff.token), data: { role: null } })).status()).toBe(403)
    const roles = await request.get(`${base}/roles`, { headers: headers(staff.token) })
    if (roles.status() !== 403) {
      expect(roles.status()).toBe(200)
      expect((await roles.json()).data.map((role: { name: string }) => role.name)).toEqual(['Club staff'])
    }
    for (const name of ['policies', 'permissions', 'access']) {
      expect((await request.get(`${base}/${name}`, { headers: headers(staff.token) })).status(), `GET /${name}`).toBe(403)
    }
    const writes: [string, string, Record<string, unknown>][] = [
      ['POST', '/roles', { name: 'Access test' }], ['POST', '/policies', { name: 'Access test' }],
      ['POST', '/permissions', { collection: 'fixtures', action: 'read', fields: '*' }],
      ['POST', '/access', { user: staff.id }],
    ]
    for (const [method, path, data] of writes) {
      expect((await request.fetch(`${base}${path}`, { method, headers: headers(staff.token), data })).status(), `${method} ${path}`).toBe(403)
    }
  } finally { await cleanup(request) }
})
