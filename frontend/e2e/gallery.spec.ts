import { randomBytes } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { adminCredentials, base, headers, login } from './support/directus'
import { png } from './support/png'

// Journey: docs/journeys/browse-albums.md. Images are generated here, never real photos.

const albumIds = new Set<number>()
const fileIds = new Set<string>()
let admin = ''

const title = () => `Gallery test ${randomBytes(6).toString('hex')}`

async function newFile(request: APIRequestContext, body: Buffer = png(64, 48)): Promise<string> {
  const name = `gallery-test-${randomBytes(6).toString('hex')}.png`
  const response = await request.post(`${base}/files`, {
    headers: headers(admin),
    multipart: { title: name, file: { name, mimeType: 'image/png', buffer: body } },
  })
  expect(response.status(), await response.text()).toBe(200)
  const id = (await response.json()).data.id as string
  fileIds.add(id)
  return id
}

async function newAlbum(request: APIRequestContext, data: Record<string, unknown>): Promise<number> {
  const response = await request.post(`${base}/items/albums`, { headers: headers(admin), data: { title: title(), kind: 'match', date: '2099-12-06', ...data } })
  expect(response.status(), await response.text()).toBe(200)
  const id = (await response.json()).data.id as number
  albumIds.add(id)
  return id
}

async function newAlbumWithPhotos(request: APIRequestContext, count: number, data: Record<string, unknown> = {}) {
  const files: string[] = []
  for (let index = 0; index < count; index += 1) files.push(await newFile(request, png(64, 48, { seed: index + 1 })))
  // Staff set the order: here the reverse of the upload order.
  const order = [...files].reverse()
  const id = await newAlbum(request, { status: 'published', ...data, photos: order.map((file, index) => ({ directus_files_id: file, sort: index + 1 })) })
  return { id, order }
}

async function albumTitle(request: APIRequestContext, id: number): Promise<string> {
  const response = await request.get(`${base}/items/albums/${id}?fields=title`, { headers: headers(admin) })
  return (await response.json()).data.title as string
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
  expect(failures, 'Remove every gallery test album and file').toEqual([])
}

/** Every request the page makes to the CMS album list or item endpoint. */
function albumRequests(page: Page): string[] {
  const log: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/items/albums')) log.push(request.url())
  })
  return log
}

const photoId = (src: string | null) => new URL(src ?? '', 'http://x').pathname.split('/').at(-1)

async function loadedImages(page: Page): Promise<number> {
  return page.locator('main img').evaluateAll((images) =>
    images.filter((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0).length)
}

test.describe.configure({ mode: 'serial' })
test.beforeAll(async ({ request }) => {
  const { email, password } = adminCredentials()
  admin = await login(request, email, password)
})
test.afterAll(async ({ request }) => {
  if (admin) await cleanup(request)
})

test('the gallery lists published albums newest first and opens an album with its photos in order', async ({ page, request }) => {
  try {
    const older = await newAlbum(request, { status: 'published', kind: 'event', date: '2099-12-05' })
    const { id: newest, order } = await newAlbumWithPhotos(request, 3, { kind: 'match', date: '2099-12-06', description: 'Under-16 cup day in Hoima' })
    // Same date as `older` but a higher id, so it is listed before it.
    const sameDay = await newAlbum(request, { status: 'published', kind: 'match', date: '2099-12-05' })
    const draft = await newAlbum(request, { date: '2099-12-07' })
    const titles = Object.fromEntries(await Promise.all([older, newest, sameDay, draft].map(async (id) => [id, await albumTitle(request, id)])))

    await page.goto('/')
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Gallery', exact: true }).click()
    await expect(page).toHaveURL(/\/gallery$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gallery')
    const list = page.getByRole('region', { name: 'Albums' })
    await expect(list.getByRole('link').first()).toBeVisible()
    const listed = await list.getByRole('link').evaluateAll((links) => links.map((link) => ({
      href: link.getAttribute('href'), title: link.querySelector('h2')?.textContent,
    })))
    const ours = listed.filter((item) => Object.values(titles).includes(item.title ?? ''))
    expect(ours, 'Published albums only, by date then id, newest first').toEqual([
      { href: `/gallery/album?id=${newest}`, title: titles[newest] },
      { href: `/gallery/album?id=${sameDay}`, title: titles[sameDay] },
      { href: `/gallery/album?id=${older}`, title: titles[older] },
    ])
    expect(listed.map((item) => item.title)).not.toContain(titles[draft])

    const card = list.getByRole('link').filter({ hasText: titles[newest] })
    await expect(card.locator('time')).toHaveAttribute('datetime', '2099-12-06')
    await expect(card.locator('time')).toHaveText('Sun 6 Dec 2099')
    await expect(card).toContainText('Match')
    const cover = card.locator('img')
    await expect(cover).toHaveAttribute('loading', 'lazy')
    await expect(cover).toHaveAttribute('src', `${base}/album-photos/${order[0]}?size=thumb`)
    const eventCard = list.getByRole('link').filter({ hasText: titles[older] })
    await expect(eventCard).toContainText('Event')
    await expect(eventCard.locator('time')).toHaveText('Sat 5 Dec 2099')
    await expect(eventCard.locator('img'), 'No cover for an album without photos').toHaveCount(0)

    await card.click()
    await expect(page).toHaveURL(new RegExp(`/gallery/album\\?id=${newest}$`))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(titles[newest])
    const photos = page.getByRole('region', { name: 'Photos' })
    await expect(photos.locator('time')).toHaveAttribute('datetime', '2099-12-06')
    await expect(photos).toContainText('Match · Sun 6 Dec 2099')
    await expect(photos).toContainText('Under-16 cup day in Hoima')
    const images = photos.locator('img')
    await expect(images).toHaveCount(3)
    expect(await images.evaluateAll((list) => list.map((image) => image.getAttribute('src')))).toEqual(order.map((file) => `${base}/album-photos/${file}?size=thumb`))
    expect(await images.evaluateAll((list) => list.map((image) => image.getAttribute('alt')))).toEqual(
      [1, 2, 3].map((n) => `Photo ${n} of 3, ${titles[newest]}`))
    await expect(images.first()).toHaveJSProperty('complete', true)

    await page.getByRole('link', { name: 'Back to the gallery', exact: true }).click()
    await expect(page).toHaveURL(/\/gallery$/)
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Gallery', exact: true })).toHaveAttribute('aria-current', 'page')
  } finally { await cleanup(request) }
})

test('the gallery says when there are no albums', async ({ page }) => {
  await page.route(`${base}/items/albums?**`, (route) => route.fulfill({ json: { data: [] } }))
  await page.goto('/gallery')
  await expect(page.getByRole('region', { name: 'Albums' })).toContainText('No albums yet.')
})

test('the gallery says when the albums could not load and retries', async ({ page }) => {
  let fail = true
  await page.route(`${base}/items/albums?**`, (route) => fail ? route.fulfill({ status: 500, json: {} }) : route.fulfill({ json: { data: [
    { id: 7, title: 'Stub album', kind: 'event', date: '2099-12-06', description: null, photos: [], highlights: [] },
  ] } }))
  await page.goto('/gallery')
  const list = page.getByRole('region', { name: 'Albums' })
  await expect(list.getByRole('status')).toHaveText('The albums could not load.')
  fail = false
  await list.getByRole('button', { name: 'Retry' }).click()
  await expect(list).toBeFocused()
  await expect(list.getByRole('link', { name: /Stub album/ })).toHaveAttribute('href', '/gallery/album?id=7')
  await expect(list.getByRole('status')).toHaveText('')
})

test('the gallery shows a loading line while the albums load', async ({ page }) => {
  const { promise: release, resolve } = Promise.withResolvers<void>()
  await page.route(`${base}/items/albums?**`, async (route) => {
    await release
    await route.fulfill({ json: { data: [] } })
  })
  await page.goto('/gallery')
  await expect(page.getByRole('region', { name: 'Albums' })).toContainText('Loading albums')
  resolve()
  await expect(page.getByRole('region', { name: 'Albums' })).toContainText('No albums yet.')
})

test.describe('with scripts off', () => {
  test.use({ javaScriptEnabled: false })

  test('the gallery and album page ask for JavaScript', async ({ page }) => {
    await page.goto('/gallery')
    const albums = page.getByRole('region', { name: 'Albums' }).locator('noscript p')
    await expect(albums).toHaveText('Turn on JavaScript to see the albums.')
    await expect(albums).toBeVisible()
    await page.goto('/gallery/album?id=1')
    const photos = page.getByRole('region', { name: 'Photos' }).locator('noscript p')
    await expect(photos).toHaveText('Turn on JavaScript to see the photos.')
    await expect(photos).toBeVisible()
    await expect(page.getByRole('link', { name: 'Back to the gallery', exact: true })).toBeVisible()
  })
})

test('the album page says when the album could not load and retries', async ({ page }) => {
  let fail = true
  await page.route(`${base}/items/albums?**`, (route) => fail ? route.abort() : route.fulfill({ json: { data: [
    { id: 7, title: 'Stub album', kind: 'event', date: '2099-12-06', description: null, photos: [], highlights: [] },
  ] } }))
  await page.goto('/gallery/album?id=7')
  const region = page.getByRole('region', { name: 'Photos' })
  await expect(region.getByRole('status')).toHaveText('The album could not load.')
  fail = false
  await region.getByRole('button', { name: 'Retry' }).click()
  await expect(region).toBeFocused()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Stub album')
})

for (const raw of [null, '', 'abc', '0', '00', '01', '-1', '+1', '1.5', '1e3', '%201', '2147483648', '9007199254740993']) {
  test(`an album id of ${JSON.stringify(raw)} shows Album not found without asking the CMS`, async ({ page }) => {
    const requests = albumRequests(page)
    await page.goto(raw === null ? '/gallery/album' : `/gallery/album?id=${raw}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Album not found')
    await expect(page.getByRole('link', { name: 'Back to the gallery', exact: true })).toHaveAttribute('href', '/gallery')
    expect(requests).toEqual([])
  })
}

test('the largest album id is asked for, and a draft or unknown album is not found', async ({ page, request }) => {
  try {
    const draft = await newAlbum(request, {})
    for (const id of ['2147483647', String(draft)]) {
      const requests = albumRequests(page)
      await page.goto(`/gallery/album?id=${id}`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Album not found')
      await expect(page.getByRole('link', { name: 'Back to the gallery', exact: true })).toBeVisible()
      expect(requests.map((url) => new URL(url).searchParams.get('filter[id][_eq]'))).toEqual([id])
      page.removeAllListeners('request')
    }
  } finally { await cleanup(request) }
})

test('on a phone an album of 50 photos loads thumbnails only, as they come near the screen', async ({ page, request }) => {
  test.setTimeout(180_000)
  try {
    const { id, order } = await newAlbumWithPhotos(request, 50)
    const photoRequests: string[] = []
    page.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/album-photos/')) photoRequests.push(req.url())
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/gallery/album?id=${id}`)
    const images = page.getByRole('region', { name: 'Photos' }).locator('img')
    await expect(images).toHaveCount(50)
    await expect.poll(() => loadedImages(page)).toBeGreaterThan(0)
    await page.waitForLoadState('networkidle')
    const firstScreen = new Set(photoRequests).size
    expect(firstScreen, 'The first screen does not fetch every photo').toBeLessThan(50)
    expect(firstScreen).toBeGreaterThan(0)

    for (const image of await images.all()) {
      await expect(image).toHaveAttribute('loading', 'lazy')
      await expect(image).toHaveAttribute('decoding', 'async')
      await expect(image).toHaveAttribute('width', '480')
      await expect(image).toHaveAttribute('height', '360')
      await expect(image.locator('..')).toHaveCSS('aspect-ratio', '4 / 3')
    }

    // Scroll down a screen at a time, as a visitor would.
    for (let step = 0; step < 100; step += 1) {
      const done = await page.evaluate(() => {
        window.scrollBy(0, window.innerHeight)
        return window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1
      })
      await page.waitForTimeout(100)
      if (done) break
    }
    await expect.poll(() => loadedImages(page), { timeout: 30_000 }).toBe(50)
    expect(new Set(photoRequests.map(photoId))).toEqual(new Set(order))
    for (const url of photoRequests) {
      expect(new URL(url).searchParams.get('size'), `${url} must be a thumbnail`).toBe('thumb')
      expect([...new URL(url).searchParams.keys()], url).toEqual(['size'])
    }
  } finally { await cleanup(request) }
})

test('the gallery and an album page with a long unbroken title and a URL in the description reflow at 320px', async ({ page, request }) => {
  try {
    const longTitle = `Gallery${'X'.repeat(200)}${randomBytes(6).toString('hex')}`
    const description = `Photos: https://example.org/${'a'.repeat(200)}/kabalega-7s-finals-day`
    const { id } = await newAlbumWithPhotos(request, 1, { title: longTitle, description })
    await page.setViewportSize({ width: 320, height: 640 })
    const scrollWidth = () => page.evaluate(() => document.documentElement.scrollWidth)

    await page.goto('/gallery')
    await expect(page.getByRole('region', { name: 'Albums' }).getByRole('link').filter({ hasText: longTitle })).toBeVisible()
    expect(await scrollWidth()).toBeLessThanOrEqual(320)

    await page.goto(`/gallery/album?id=${id}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(longTitle)
    await expect(page.getByRole('region', { name: 'Photos' })).toContainText(description)
    expect(await scrollWidth()).toBeLessThanOrEqual(320)
  } finally { await cleanup(request) }
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`the gallery and an album page with content meet WCAG AA with reduced motion ${reducedMotion}`, async ({ page, request }) => {
    try {
      const { id } = await newAlbumWithPhotos(request, 2, { description: 'Finals day' })
      await page.emulateMedia({ reducedMotion })
      const analyse = async () => (await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()).violations

      await page.goto('/gallery')
      await expect(page.getByRole('region', { name: 'Albums' }).getByRole('link').first()).toBeVisible()
      expect(await analyse()).toEqual([])

      await page.goto(`/gallery/album?id=${id}`)
      await expect(page.getByRole('region', { name: 'Photos' }).locator('img')).toHaveCount(2)
      await expect.poll(() => loadedImages(page)).toBeGreaterThan(0)
      expect(await analyse()).toEqual([])
    } finally { await cleanup(request) }
  })
}
