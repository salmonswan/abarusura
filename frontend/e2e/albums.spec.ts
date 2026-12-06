import { randomBytes, randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test'
import { loadAlbums } from '../src/lib/albums-api'
import { youtubeId } from '../src/lib/youtube'
import { adminCredentials, base, createUser, headers, login, staffRole } from './support/directus'
import { exifWith, png, webpWidth } from './support/png'

// Journey: docs/journeys/publish-an-album.md. Images are generated here, never real photos.

const albumIds = new Set<number>()
const fileIds = new Set<string>()
const userIds = new Set<string>()
let admin = ''
let staff = ''
let staffId = ''
const videoId = 'dQw4w9WgXcQ'

const album = (overrides: Record<string, unknown> = {}) => ({
  title: `Album test ${randomBytes(6).toString('hex')}`, kind: 'match', date: '2099-12-06', ...overrides,
})

async function createAlbum(request: APIRequestContext, token: string, data: Record<string, unknown> = album()) {
  const response = await request.post(`${base}/items/albums`, { headers: headers(token), data })
  if (response.ok()) albumIds.add((await response.json()).data.id)
  return response
}

async function newAlbum(request: APIRequestContext, token: string, data: Record<string, unknown> = album()): Promise<number> {
  const response = await createAlbum(request, token, data)
  expect(response.status(), await response.text()).toBe(200)
  return (await response.json()).data.id as number
}

async function upload(request: APIRequestContext, token: string, file: { name?: string; type?: string; body?: Buffer } = {}) {
  const name = file.name ?? `album-test-${randomBytes(6).toString('hex')}.png`
  const response = await request.post(`${base}/files`, {
    headers: headers(token),
    multipart: { title: name, file: { name, mimeType: file.type ?? 'image/png', buffer: file.body ?? png(4, 4) } },
  })
  if (response.ok()) fileIds.add((await response.json()).data.id)
  return response
}

async function newFile(request: APIRequestContext, token: string, body?: Buffer): Promise<string> {
  const response = await upload(request, token, { body })
  expect(response.status(), await response.text()).toBe(200)
  return (await response.json()).data.id as string
}

async function fileCount(request: APIRequestContext): Promise<number> {
  const response = await request.get(`${base}/files?aggregate[count]=*`, { headers: headers(admin) })
  expect(response.status()).toBe(200)
  return Number((await response.json()).data[0].count)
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
  for (const id of userIds) {
    const response = await request.delete(`${base}/users/${id}`, { headers: headers(admin) })
    if (response.status() === 204) userIds.delete(id)
    else failures.push(`user ${id}: ${response.status()}`)
  }
  expect(failures, 'Remove every album test row, file and user').toEqual([])
}

const photoRoute = (id: string) => `${base}/album-photos/${id}`

test.describe.configure({ mode: 'serial' })
test.beforeAll(async ({ request }) => {
  const { email, password } = adminCredentials()
  admin = await login(request, email, password)
  const user = await createUser(request, admin, await staffRole(request, admin))
  staffId = user.id
  staff = user.token
})
test.afterAll(async ({ request }) => {
  if (!admin) return
  if (staffId) userIds.add(staffId)
  await cleanup(request)
})

test('staff create a draft album, then edit, publish and delete it', async ({ request }) => {
  try {
    for (const kind of ['match', 'event']) {
      const id = await newAlbum(request, staff, album({ kind, description: 'Under-16 cup day' }))
      const created = await request.get(`${base}/items/albums/${id}`, { headers: headers(staff) })
      expect((await created.json()).data).toMatchObject({ status: 'draft', kind, date: '2099-12-06', description: 'Under-16 cup day' })
      expect((await request.get(`${base}/items/albums/${id}`)).status(), 'A new album is a draft that Public cannot read').toBe(403)
      const edited = await request.patch(`${base}/items/albums/${id}`, { headers: headers(staff), data: { title: 'Renamed album', date: '2099-12-07' } })
      expect(edited.status()).toBe(200)
      expect((await edited.json()).data).toMatchObject({ title: 'Renamed album', date: '2099-12-07', status: 'draft' })
      expect((await request.patch(`${base}/items/albums/${id}`, { headers: headers(staff), data: { status: 'published' } })).status()).toBe(200)
      const published = await request.get(`${base}/items/albums/${id}`)
      expect(published.status()).toBe(200)
      expect((await published.json()).data).toMatchObject({ id, title: 'Renamed album', status: 'published' })
      const deleted = await request.delete(`${base}/items/albums/${id}`, { headers: headers(staff) })
      expect(deleted.status()).toBe(204)
      albumIds.delete(id)
      expect((await request.get(`${base}/items/albums/${id}`, { headers: headers(admin) })).status()).toBe(403)
    }
    for (const missing of ['title', 'kind', 'date']) {
      const data = album()
      delete (data as Record<string, unknown>)[missing]
      expect((await createAlbum(request, staff, data)).status(), `An album needs a ${missing}`).toBe(400)
    }
    const party = await createAlbum(request, staff, album({ kind: 'party' }))
    expect(party.status()).toBe(400)
    expect((await party.json()).errors[0].extensions).toMatchObject({ code: 'INVALID_PAYLOAD', field: 'kind' })
    const id = await newAlbum(request, staff)
    const changed = await request.patch(`${base}/items/albums/${id}`, { headers: headers(admin), data: { kind: 'party' } })
    expect(changed.status()).toBe(400)
  } finally { await cleanup(request) }
})

test('staff save an album with 50 photos in their order and Public reads all 50', async ({ request }) => {
  test.setTimeout(120_000)
  try {
    const files: string[] = []
    for (let index = 0; index < 50; index += 1) files.push(await newFile(request, staff, png(8, 6, { seed: index })))
    // The admin app saves the order staff drag photos into as the junction sort value.
    const order = [...files].reverse()
    const id = await newAlbum(request, staff, album({
      photos: order.map((file, index) => ({ directus_files_id: file, sort: index + 1 })),
    }))
    const query = 'fields=photos.id,photos.directus_files_id&deep[photos][_limit]=-1&deep[photos][_sort]=sort'
    const saved = await request.get(`${base}/items/albums/${id}?${query}`, { headers: headers(staff) })
    expect(saved.status()).toBe(200)
    const rows = (await saved.json()).data.photos as { id: number; directus_files_id: string }[]
    expect(rows.map((row) => row.directus_files_id)).toEqual(order)
    expect((await request.patch(`${base}/items/albums/${id}`, { headers: headers(staff), data: { status: 'published' } })).status()).toBe(200)
    const read = await request.get(`${base}/items/albums/${id}?${query}`)
    expect(read.status()).toBe(200)
    expect(((await read.json()).data.photos as { directus_files_id: string }[]).map((row) => row.directus_files_id)).toEqual(order)
    // Staff move the last photo to the front.
    const moved = await request.patch(`${base}/items/albums/${id}`, { headers: headers(staff), data: {
      photos: { create: [], delete: [], update: rows.map((row, index) => ({ id: row.id, sort: index === rows.length - 1 ? 0 : index + 1 })) },
    } })
    expect(moved.status()).toBe(200)
    const site = (await loadAlbums(fetch, base)).find((item) => item.id === id)
    expect(site?.photos).toEqual([order[49], ...order.slice(0, 49)].map((file) => photoRoute(file!)))
    for (const url of [site!.photos[0]!, site!.photos[25]!, site!.photos[49]!]) {
      const photo = await request.get(url)
      expect(photo.status(), url).toBe(200)
      expect(photo.headers()['content-type']).toBe('image/webp')
    }
  } finally { await cleanup(request) }
})

test('staff add YouTube highlights without uploading a video', async ({ request }) => {
  try {
    const files = await fileCount(request)
    const highlights = [
      { title: 'Full match', url: `https://www.youtube.com/watch?v=${videoId}` },
      { title: 'Try of the day', url: 'https://youtu.be/a-b_c-d_e-f' },
      { title: 'Phone view', url: `https://m.youtube.com/watch?v=${videoId}&t=42s` },
      { title: 'Short', url: 'https://www.youtube.com/shorts/A1b2C3d4E5f' },
    ]
    const id = await newAlbum(request, staff, album({ highlights: highlights.slice(0, 2) }))
    const updated = await request.patch(`${base}/items/albums/${id}`, { headers: headers(staff), data: { highlights } })
    expect(updated.status()).toBe(200)
    expect((await updated.json()).data.highlights).toEqual(highlights)
    expect(await fileCount(request), 'No file is uploaded for a highlight').toBe(files)
    expect((await request.patch(`${base}/items/albums/${id}`, { headers: headers(staff), data: { highlights: [] } })).status()).toBe(200)
    expect((await request.patch(`${base}/items/albums/${id}`, { headers: headers(staff), data: { highlights: null } })).status()).toBe(200)
  } finally { await cleanup(request) }
})

const refusedLinks: unknown[] = [
  'javascript:alert(1)',
  `javascript:alert(1)//https://youtu.be/${videoId}`,
  `http://www.youtube.com/watch?v=${videoId}`,
  `https://evil.example/watch?v=${videoId}`,
  `https://youtube.com.evil.example/watch?v=${videoId}`,
  `https://www.youtube.com/watch?v=${videoId}x`,
  `https://www.youtube.com/embed/${videoId}`,
  `https://user@youtu.be/${videoId}`,
  `data:text/html,https://youtu.be/${videoId}`,
  '', '   ', null, 42,
]

test('highlights refuse anything but https YouTube links, for every account', async ({ request }) => {
  try {
    const good = { title: 'Good', url: `https://youtu.be/${videoId}` }
    const id = await newAlbum(request, admin, album({ highlights: [good] }))
    const refused = async (response: APIResponse, label: string) => {
      expect(response.status(), label).toBe(400)
      const error = (await response.json()).errors[0]
      expect(error.extensions, label).toMatchObject({ code: 'INVALID_PAYLOAD', field: 'highlights' })
    }
    const payloads: unknown[] = [
      ...refusedLinks.map((url) => [good, { title: 'Bad', url }]),
      [{ title: 'No link' }],
      ['https://youtu.be/dQw4w9WgXcQ'],
      [{ title: { nested: true }, url: good.url }],
      { title: 'Not a list', url: good.url },
      'not json',
      // A JSON string would otherwise reach Postgres and be stored as a list.
      JSON.stringify([{ title: 'Bad', url: 'javascript:alert(1)' }]),
    ]
    for (const token of [admin, staff]) {
      for (const highlights of payloads) {
        const label = `${token === admin ? 'admin' : 'staff'} ${JSON.stringify(highlights)}`
        await refused(await createAlbum(request, token, album({ highlights })), `create ${label}`)
        await refused(await request.patch(`${base}/items/albums/${id}`, { headers: headers(token), data: { highlights } }), `update ${label}`)
        await refused(await request.patch(`${base}/items/albums`, { headers: headers(token), data: { keys: [id], data: { highlights } } }), `batch update ${label}`)
      }
    }
    // An album created inside a photo link goes through the same check.
    const file = await newFile(request, staff)
    const nested = await request.post(`${base}/items/albums_files`, { headers: headers(staff), data: {
      directus_files_id: file, albums_id: album({ highlights: [{ title: 'Bad', url: 'javascript:alert(1)' }] }),
    } })
    expect(nested.status()).toBe(400)
    const unchanged = await request.get(`${base}/items/albums/${id}`, { headers: headers(admin) })
    expect((await unchanged.json()).data.highlights).toEqual([good])
  } finally { await cleanup(request) }
})

test('the album rules and the site loader accept the same YouTube links', async ({ request }) => {
  try {
    const links = [
      `https://www.youtube.com/watch?v=${videoId}`, `https://youtube.com/watch?v=${videoId}`,
      `https://m.youtube.com/watch?v=${videoId}`, `https://youtu.be/${videoId}?si=x`,
      `https://www.youtube.com/shorts/${videoId}/`, `https://www.youtube.com/watch?feature=share&v=${videoId}`,
      `https://music.youtube.com/watch?v=${videoId}`, `https://www.youtube.com:8443/watch?v=${videoId}`,
      `https://www.youtube.com/watch?v=${videoId}&v=${videoId}`, `https://www.youtube.com/watch?v=${videoId}#t=1`,
      `https://youtu.be/${videoId}/extra`, `//www.youtube.com/watch?v=${videoId}`,
      ...refusedLinks.filter((url) => typeof url === 'string'),
    ]
    for (const url of links) {
      const response = await createAlbum(request, admin, album({ highlights: [{ title: 'Link', url }] }))
      expect(response.status() === 200, `${url}: Directus and youtubeId() must agree`).toBe(youtubeId(url) !== null)
    }
  } finally { await cleanup(request) }
})

test('the site loads published albums only, with photos and highlight links', async ({ request }) => {
  try {
    const [first, second] = [await newFile(request, staff), await newFile(request, staff)]
    const draftFile = await newFile(request, staff)
    const id = await newAlbum(request, staff, album({
      kind: 'event', date: '2099-12-05', description: 'Kabalega 7s finals', status: 'published',
      photos: [{ directus_files_id: second, sort: 1 }, { directus_files_id: first, sort: 2 }],
      highlights: [{ title: 'Final', url: `https://youtu.be/${videoId}` }],
    }))
    const draftId = await newAlbum(request, staff, album({ photos: [{ directus_files_id: draftFile, sort: 1 }] }))
    const albums = await loadAlbums(fetch, base)
    expect(albums.map((item) => item.id)).toContain(id)
    expect(albums.map((item) => item.id)).not.toContain(draftId)
    expect(JSON.stringify(albums)).not.toContain(draftFile)
    expect(albums.find((item) => item.id === id)).toEqual({
      id, title: expect.stringMatching(/^Album test /), kind: 'event', date: '2099-12-05', description: 'Kabalega 7s finals',
      photos: [photoRoute(second), photoRoute(first)],
      highlights: [{ id: videoId, title: 'Final', url: `https://www.youtube.com/watch?v=${videoId}` }],
    })
    expect((await request.patch(`${base}/items/albums/${id}`, { headers: headers(staff), data: { status: 'draft' } })).status()).toBe(200)
    expect((await loadAlbums(fetch, base)).map((item) => item.id), 'An album set back to draft leaves the site').not.toContain(id)
  } finally { await cleanup(request) }
})

test('uploads accept only JPEG, PNG or WebP files up to 10 MB', async ({ request }) => {
  try {
    const files = await fileCount(request)
    const refused = [
      { name: 'clip.mp4', type: 'video/mp4', body: randomBytes(2048) },
      { name: 'clip.mov', type: 'video/quicktime', body: randomBytes(2048) },
      { name: 'logo.svg', type: 'image/svg+xml', body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') },
      { name: 'page.html', type: 'text/html', body: Buffer.from('<script>alert(1)</script>') },
      { name: 'photo.heic', type: 'image/heic', body: randomBytes(2048) },
    ]
    for (const file of refused) {
      const response = await upload(request, staff, file)
      expect(response.status(), file.type).toBe(400)
    }
    const large = Buffer.concat([png(4, 4), Buffer.alloc(10 * 1024 * 1024 + 1 - png(4, 4).length)])
    expect((await upload(request, staff, { name: 'large.png', body: large })).status(), 'Over 10 MB').toBe(413)
    expect(await fileCount(request), 'No refused upload is kept').toBe(files)
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      expect((await upload(request, staff, { name: `ok.${type.slice(6)}`, type, body: png(4, 4) })).status(), type).toBe(200)
    }
  } finally { await cleanup(request) }
})

test('the photo route serves only photos of published albums', async ({ request }) => {
  try {
    const draftFile = await newFile(request, staff)
    const unlinked = await newFile(request, staff)
    const publishedFile = await newFile(request, staff)
    const draftId = await newAlbum(request, staff, album({ photos: [{ directus_files_id: draftFile, sort: 1 }] }))
    const publishedId = await newAlbum(request, staff, album({ status: 'published', photos: [{ directus_files_id: publishedFile, sort: 1 }] }))
    const answers = []
    for (const id of [draftFile, unlinked, randomUUID(), 'not-a-file-id', '..%2Fusers']) {
      const response = await request.get(photoRoute(id))
      answers.push({ status: response.status(), body: await response.text() })
    }
    expect(answers[0]!.status).toBe(404)
    for (const answer of answers) expect(answer, 'Draft, unlinked and unknown files are indistinguishable').toEqual(answers[0])
    expect((await request.get(photoRoute(publishedFile))).status()).toBe(200)
    expect((await request.head(photoRoute(draftFile))).status()).toBe(404)
    // A file labelled as a PNG that is not one is never served, even when published.
    const fake = await upload(request, staff, { name: 'fake.png', type: 'image/png', body: Buffer.from('<html><script>alert(1)</script></html>') })
    expect(fake.status()).toBe(200)
    const fakeId = (await fake.json()).data.id as string
    const withFake = await request.patch(`${base}/items/albums/${publishedId}`, { headers: headers(staff), data: {
      photos: { create: [{ directus_files_id: fakeId, sort: 2 }], update: [], delete: [] },
    } })
    expect(withFake.status()).toBe(200)
    const fakeServed = await request.get(photoRoute(fakeId))
    expect(fakeServed.status()).not.toBe(200)
    expect(await fakeServed.text()).not.toContain('<script>')
    // Publishing the draft album serves its photo; setting it back to draft stops it.
    expect((await request.patch(`${base}/items/albums/${draftId}`, { headers: headers(staff), data: { status: 'published' } })).status()).toBe(200)
    expect((await request.get(photoRoute(draftFile))).status()).toBe(200)
    expect((await request.patch(`${base}/items/albums/${draftId}`, { headers: headers(staff), data: { status: 'draft' } })).status()).toBe(200)
    const hidden = await request.get(photoRoute(draftFile))
    expect({ status: hidden.status(), body: await hidden.text() }).toEqual(answers[0])
  } finally { await cleanup(request) }
})

test('the photo route serves a small web copy without metadata, and Public cannot get the original', async ({ request }) => {
  try {
    const marker = `GPS-${randomBytes(8).toString('hex')}`
    const wide = await newFile(request, staff, png(2000, 8, { seed: 3, exif: exifWith(marker) }))
    const narrow = await newFile(request, staff, png(800, 8, { seed: 4, exif: exifWith(marker) }))
    await newAlbum(request, staff, album({ status: 'published', photos: [{ directus_files_id: wide, sort: 1 }, { directus_files_id: narrow, sort: 2 }] }))
    const original = await request.get(`${base}/assets/${wide}`, { headers: headers(admin) })
    expect(original.status()).toBe(200)
    expect((await original.body()).toString('latin1'), 'The test image carries the metadata marker').toContain(marker)
    for (const [file, width] of [[wide, 1600], [narrow, 800]] as const) {
      const response = await request.get(photoRoute(file))
      expect(response.status()).toBe(200)
      expect(response.headers()['content-type']).toBe('image/webp')
      expect(response.headers()['x-content-type-options']).toBe('nosniff')
      const maxAge = Number(/max-age=(\d+)/.exec(response.headers()['cache-control'] ?? '')?.[1])
      expect(maxAge, 'Cached for at most an hour').toBeGreaterThan(0)
      expect(maxAge).toBeLessThanOrEqual(3600)
      const body = await response.body()
      expect(webpWidth(body)).toBe(width)
      const text = body.toString('latin1')
      expect(text, 'No metadata marker').not.toContain(marker)
      expect(text, 'No EXIF chunk').not.toContain('EXIF')
      expect(text).not.toContain('Exif')
      for (const path of [`/assets/${file}`, `/assets/${file}?width=100`, `/assets/${file}?download`]) {
        const asset = await request.get(`${base}${path}`)
        expect(asset.status(), `${path} must refuse Public`).toBe(403)
      }
    }
  } finally { await cleanup(request) }
})

test('public cannot create, change or delete albums, photo links or files', async ({ request }) => {
  try {
    const file = await newFile(request, staff)
    const id = await newAlbum(request, staff, album({ status: 'published', photos: [{ directus_files_id: file, sort: 1 }] }))
    const before = await request.get(`${base}/items/albums/${id}?fields=*,photos.*`, { headers: headers(admin) })
    const link = (await before.json()).data.photos[0].id as number
    expect((await createAlbum(request, '', album())).status()).toBe(403)
    expect((await request.patch(`${base}/items/albums/${id}`, { data: { title: 'Changed' } })).status()).toBe(403)
    expect((await request.delete(`${base}/items/albums/${id}`)).status()).toBe(403)
    expect((await request.post(`${base}/items/albums_files`, { data: { albums_id: id, directus_files_id: file } })).status()).toBe(403)
    expect((await request.patch(`${base}/items/albums_files/${link}`, { data: { sort: 9 } })).status()).toBe(403)
    expect((await request.delete(`${base}/items/albums_files/${link}`)).status()).toBe(403)
    expect((await upload(request, '')).status()).toBe(403)
    expect((await request.patch(`${base}/files/${file}`, { data: { title: 'Changed' } })).status()).toBe(403)
    expect((await request.delete(`${base}/files/${file}`)).status()).toBe(403)
    const after = await request.get(`${base}/items/albums/${id}?fields=*,photos.*`, { headers: headers(admin) })
    expect((await after.json()).data).toEqual((await before.json()).data)
    expect((await request.get(`${base}/files/${file}`, { headers: headers(admin) })).status()).toBe(200)
  } finally { await cleanup(request) }
})

test('the photo route serves a gallery thumbnail at most 480px wide, with the same gating and headers', async ({ request }) => {
  try {
    const marker = `GPS-${randomBytes(8).toString('hex')}`
    const wide = await newFile(request, staff, png(2000, 8, { seed: 5, exif: exifWith(marker) }))
    const small = await newFile(request, staff, png(300, 8, { seed: 6, exif: exifWith(marker) }))
    const draftFile = await newFile(request, staff)
    const unlinked = await newFile(request, staff)
    await newAlbum(request, staff, album({ status: 'published', photos: [{ directus_files_id: wide, sort: 1 }, { directus_files_id: small, sort: 2 }] }))
    await newAlbum(request, staff, album({ photos: [{ directus_files_id: draftFile, sort: 1 }] }))
    const thumb = (id: string, query = 'size=thumb') => `${photoRoute(id)}?${query}`
    const sameHeaders = (response: APIResponse) => {
      const { 'content-type': type, 'cache-control': cache, 'content-security-policy': csp, 'x-content-type-options': nosniff,
        'cross-origin-resource-policy': corp } = response.headers()
      return { type, cache, csp, nosniff, corp }
    }
    const full = await request.get(photoRoute(wide))
    expect(full.status()).toBe(200)
    expect(webpWidth(await full.body()), 'Without size the route serves the 1600px copy').toBe(1600)
    for (const [file, width] of [[wide, 480], [small, 300]] as const) {
      const response = await request.get(thumb(file))
      expect(response.status()).toBe(200)
      expect(sameHeaders(response), 'The thumbnail has the headers and cache of the full photo').toEqual(sameHeaders(full))
      expect(response.headers()['content-type']).toBe('image/webp')
      const body = await response.body()
      expect(webpWidth(body), 'At most 480px wide, and small photos are not enlarged').toBe(width)
      const text = body.toString('latin1')
      expect(text, 'No metadata marker').not.toContain(marker)
      expect(text, 'No EXIF chunk').not.toContain('EXIF')
      expect(text).not.toContain('Exif')
    }
    for (const query of ['size=thumb&width=2000', 'size=thumb&format=png', 'size=thumb&transforms=[["resize",{"width":3000}]]', 'size=thumb&quality=100']) {
      const response = await request.get(thumb(wide, query))
      expect(response.status(), query).toBe(200)
      expect(response.headers()['content-type'], query).toBe('image/webp')
      expect(webpWidth(await response.body()), `${query} is ignored`).toBe(480)
    }
    const refused = await request.get(photoRoute(randomUUID()))
    const answer = { status: refused.status(), body: await refused.text() }
    expect(answer.status).toBe(404)
    for (const url of [
      thumb(draftFile), thumb(unlinked), thumb(randomUUID()),
      thumb(wide, 'size=huge'), thumb(wide, 'size=thumb&size=thumb'), thumb(wide, 'size=full'), thumb(wide, 'size='),
      thumb(wide, 'size=THUMB'), thumb(wide, 'size=480'),
    ]) {
      const response = await request.get(url)
      expect({ status: response.status(), body: await response.text() }, `${url} gets the standard 404`).toEqual(answer)
    }
    expect((await request.head(thumb(draftFile))).status()).toBe(404)
    for (const path of [`/assets/${wide}`, `/assets/${wide}?width=480`, `/assets/${wide}?key=system-small-cover`]) {
      expect((await request.get(`${base}${path}`)).status(), `${path} must refuse Public`).toBe(403)
    }
  } finally { await cleanup(request) }
})
