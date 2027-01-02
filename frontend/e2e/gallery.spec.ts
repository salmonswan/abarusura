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

// The photo viewer: open, step, swipe, close, and load only the photos it needs.

/** Web copies are photo route requests with no size, so thumbnails are not counted. */
function webCopyRequests(page: Page): string[] {
  const log: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname.startsWith('/album-photos/') && url.search === '') log.push(req.url())
  })
  return log
}

async function viewerImagesLoaded(page: Page): Promise<boolean> {
  return page.getByRole('dialog').locator('.stage img').evaluateAll((images) =>
    images.length > 0 && images.every((image) => (image as HTMLImageElement).complete))
}

type Point = { x: number, y: number }

/** A real touch swipe through the Chromium DevTools protocol, so the page sees pointerType touch. */
async function swipe(page: Page, from: Point, to: Point) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
  for (let step = 1; step <= 5; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{
      x: from.x + ((to.x - from.x) * step) / 5, y: from.y + ((to.y - from.y) * step) / 5,
    }] })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

const centre = (page: Page): Point => {
  const size = page.viewportSize() ?? { width: 390, height: 844 }
  return { x: size.width / 2, y: size.height / 2 }
}
const swipeLeft = (page: Page, distance = 150) => swipe(page, centre(page), { x: centre(page).x - distance, y: centre(page).y })
const swipeRight = (page: Page, distance = 150) => swipe(page, centre(page), { x: centre(page).x + distance, y: centre(page).y })

test('theatre opens from the album and jumps to a distant photo from the filmstrip', async ({ page, request }) => {
  try {
    const { id, order } = await newAlbumWithPhotos(request, 12)
    const name = await albumTitle(request, id)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`/gallery/album?id=${id}`)
    const region = page.getByRole('region', { name: 'Photos' })
    const open = region.getByRole('button', { name: 'View in theatre', exact: true })
    await expect(open).toBeVisible()
    const address = page.url()
    const scroll = await page.evaluate(() => window.scrollY)
    const copies = webCopyRequests(page)
    await open.click()
    const dialog = page.getByRole('dialog', { name })
    const strip = dialog.getByRole('group', { name: 'Filmstrip' })
    const jump = (n: number) => strip.getByRole('button', { name: `Jump to photo ${n} of 12`, exact: true })
    await expect(jump(1)).toHaveAttribute('aria-current', 'true')
    await expect(strip.locator('button[tabindex="0"]')).toHaveCount(1)
    await expect(jump(9).locator('img')).toHaveAttribute('loading', 'lazy')
    await expect(jump(9).locator('img')).toHaveAttribute('src', `${base}/album-photos/${order[8]}?size=thumb`)
    await expect(dialog.getByRole('img')).toHaveAttribute('alt', `Photo 1 of 12, ${name}`)
    await expect.poll(() => viewerImagesLoaded(page)).toBe(true)
    expect(copies.map(photoId).sort()).toEqual([order[0], order[1]].sort())

    await jump(9).click()
    await expect(dialog.getByRole('img')).toHaveAttribute('alt', `Photo 9 of 12, ${name}`)
    await expect(jump(9)).toHaveAttribute('aria-current', 'true')
    await expect.poll(() => viewerImagesLoaded(page)).toBe(true)
    expect(copies.map(photoId).sort()).toEqual([order[0], order[1], order[7], order[8], order[9]].sort())
    const expectFrameVisible = async (frame: ReturnType<typeof jump>) => {
      const rail = (await strip.boundingBox())!
      const item = (await frame.boundingBox())!
      expect(item.x).toBeGreaterThanOrEqual(rail.x - 1)
      expect(item.x + item.width).toBeLessThanOrEqual(rail.x + rail.width + 1)
    }
    await page.keyboard.press('End')
    await expect(jump(12)).toBeFocused()
    await expect(jump(12)).toHaveAttribute('aria-current', 'true')
    await expectFrameVisible(jump(12))
    await page.keyboard.press('ArrowLeft')
    await expect(jump(11)).toBeFocused()
    await expect(dialog.getByRole('img')).toHaveAttribute('alt', `Photo 11 of 12, ${name}`)
    await page.keyboard.press('Home')
    await expect(jump(1)).toBeFocused()
    await expectFrameVisible(jump(1))
    await jump(9).click()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(open, 'A distant jump gives focus back to the visible opener').toBeFocused()
    expect(page.url()).toBe(address)
    expect(await page.evaluate(() => window.scrollY)).toBe(scroll)
  } finally { await cleanup(request) }
})

test('short theatre reveals its filmstrip without moving the main controls', async ({ page, request }) => {
  try {
    const { id } = await newAlbumWithPhotos(request, 3)
    const name = await albumTitle(request, id)
    await page.setViewportSize({ width: 320, height: 256 })
    await page.goto(`/gallery/album?id=${id}`)
    await page.getByRole('button', { name: `Photo 2 of 3, ${name}`, exact: true }).click()
    const dialog = page.getByRole('dialog', { name })
    const strip = dialog.getByRole('group', { name: 'Filmstrip' })
    const close = dialog.getByRole('button', { name: 'Close', exact: true })
    const next = dialog.getByRole('button', { name: 'Next photo', exact: true })
    const toggle = dialog.getByRole('button', { name: 'Show filmstrip' })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(strip).toBeHidden()
    const controlPositions = [await close.boundingBox(), await next.boundingBox()]
    await toggle.click()
    await expect(strip.getByRole('button', { name: 'Jump to photo 2 of 3' })).toHaveAttribute('aria-current', 'true')
    expect([await close.boundingBox(), await next.boundingBox()]).toEqual(controlPositions)
    await dialog.getByRole('button', { name: 'Hide filmstrip' }).click()
    await expect(strip).toBeHidden()
    await expect(toggle).toBeFocused()
    await page.addStyleTag({ content: ':root { font-size: 200% }' })
    const previous = dialog.getByRole('button', { name: 'Previous photo', exact: true })
    for (const control of [close, previous, next, toggle]) {
      const box = (await control.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(320)
      expect(box.y + box.height).toBeLessThanOrEqual(256)
    }
  } finally { await cleanup(request) }
})

test('theatre entry is absent for an empty album and one photo needs no filmstrip', async ({ page, request }) => {
  try {
    const id = await newAlbum(request, { status: 'published' })
    await page.goto(`/gallery/album?id=${id}`)
    await expect(page.getByText('No photos in this album yet.')).toBeVisible()
    const open = page.getByRole('button', { name: 'View in theatre', exact: true })
    await expect(open).toHaveCount(0)
    const single = await newAlbumWithPhotos(request, 1)
    const name = await albumTitle(request, single.id)
    await page.goto(`/gallery/album?id=${single.id}`)
    await open.click()
    const dialog = page.getByRole('dialog', { name })
    await expect(dialog.getByRole('img')).toHaveAttribute('alt', `Photo 1 of 1, ${name}`)
    await expect(dialog.getByRole('group', { name: 'Filmstrip' })).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Next photo', exact: true })).toBeDisabled()
  } finally { await cleanup(request) }
})

test('a photo opens full screen, the arrow keys and buttons move between photos, and Escape returns to the same thumbnail', async ({ page, request }) => {
  try {
    const { id, order } = await newAlbumWithPhotos(request, 3)
    const albumName = await albumTitle(request, id)
    await page.goto(`/gallery/album?id=${id}`)
    const region = page.getByRole('region', { name: 'Photos' })
    const thumbs = region.getByRole('button', { name: /^Photo \d of 3, / })
    await expect(thumbs).toHaveCount(3)
    expect(await thumbs.evaluateAll((list) => list.map((button) => button.getAttribute('type')))).toEqual(['button', 'button', 'button'])
    await expect(page.getByRole('dialog'), 'No viewer before a photo is opened').toHaveCount(0)
    const scrollBefore = await page.evaluate(() => window.scrollY)
    const url = page.url()

    await region.getByRole('button', { name: `Photo 2 of 3, ${albumName}`, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: albumName })
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveJSProperty('open', true)
    expect(await dialog.evaluate((element) => element.matches(':modal')), 'The viewer is a modal dialog').toBe(true)
    const box = await dialog.boundingBox()
    const viewport = page.viewportSize()!
    expect(box).toEqual({ x: 0, y: 0, width: viewport.width, height: viewport.height })

    const shown = dialog.getByRole('img')
    await expect(shown).toHaveCount(1)
    await expect(shown).toHaveAttribute('alt', `Photo 2 of 3, ${albumName}`)
    await expect(shown).toHaveAttribute('src', `${base}/album-photos/${order[1]}`)
    await expect(shown).toBeVisible()
    await expect(dialog).toContainText('Photo 2 of 3')
    await expect(dialog).toContainText(albumName)
    const previous = dialog.getByRole('button', { name: 'Previous photo', exact: true })
    const next = dialog.getByRole('button', { name: 'Next photo', exact: true })
    await expect(previous).toBeEnabled()
    await expect(next).toBeEnabled()

    await page.keyboard.press('ArrowRight')
    await expect(shown).toHaveAttribute('alt', `Photo 3 of 3, ${albumName}`)
    await expect(shown).toHaveAttribute('src', `${base}/album-photos/${order[2]}`)
    await expect(dialog).toContainText('Photo 3 of 3')
    await expect(next, 'No next photo after the last').toBeDisabled()
    await page.keyboard.press('ArrowRight')
    await expect(dialog, 'The count never wraps').toContainText('Photo 3 of 3')

    await previous.click()
    await expect(shown).toHaveAttribute('alt', `Photo 2 of 3, ${albumName}`)
    await page.keyboard.press('ArrowLeft')
    await expect(shown).toHaveAttribute('alt', `Photo 1 of 3, ${albumName}`)
    await expect(previous, 'No previous photo before the first').toBeDisabled()
    await page.keyboard.press('ArrowLeft')
    await expect(dialog).toContainText('Photo 1 of 3')
    await next.click()
    await next.click()
    await expect(shown).toHaveAttribute('alt', `Photo 3 of 3, ${albumName}`)
    await expect(next).toBeDisabled()
    await expect(dialog.locator(':focus'), 'Focus stays in the viewer when Next turns off').toHaveCount(1)

    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(region.getByRole('button', { name: `Photo 3 of 3, ${albumName}`, exact: true }), 'Focus returns to the photo last shown').toBeFocused()
    expect(page.url()).toBe(url)
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore)

    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', { name: albumName }).getByRole('img')).toHaveAttribute('alt', `Photo 3 of 3, ${albumName}`)
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).press('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(region.getByRole('button', { name: `Photo 3 of 3, ${albumName}`, exact: true })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(region.getByRole('button', { name: `Photo 2 of 3, ${albumName}`, exact: true })).toBeFocused()
    await page.keyboard.press('Space')
    await expect(page.getByRole('dialog', { name: albumName }).getByRole('img')).toHaveAttribute('alt', `Photo 2 of 3, ${albumName}`)
  } finally { await cleanup(request) }
})

test.describe('on a touch phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  test('panning the filmstrip scrolls it without advancing the stage', async ({ page, request }) => {
    try {
      const { id } = await newAlbumWithPhotos(request, 12)
      const name = await albumTitle(request, id)
      await page.goto(`/gallery/album?id=${id}`)
      await page.getByRole('button', { name: 'View in theatre', exact: true }).tap()
      const dialog = page.getByRole('dialog', { name })
      const strip = dialog.getByRole('group', { name: 'Filmstrip' })
      const box = await strip.boundingBox()
      expect(box).not.toBeNull()
      const { x, y, width, height } = box!
      await swipe(page, { x: x + width - 48, y: y + height / 2 }, { x: x + 32, y: y + height / 2 })
      await expect.poll(() => strip.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
      await expect(dialog.getByRole('img')).toHaveAttribute('alt', `Photo 1 of 12, ${name}`)
    } finally { await cleanup(request) }
  })

  test('a tapped photo opens full screen, swipes move between photos without wrapping, and Close returns to the album', async ({ page, request }) => {
    try {
      const { id, order } = await newAlbumWithPhotos(request, 3)
      const albumName = await albumTitle(request, id)
      await page.goto(`/gallery/album?id=${id}`)
      const region = page.getByRole('region', { name: 'Photos' })
      await region.getByRole('button', { name: `Photo 1 of 3, ${albumName}`, exact: true }).tap()
      const dialog = page.getByRole('dialog', { name: albumName })
      const shown = dialog.getByRole('img')
      await expect(shown).toHaveAttribute('alt', `Photo 1 of 3, ${albumName}`)
      await expect(dialog.getByRole('button', { name: 'Previous photo', exact: true })).toBeDisabled()
      await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeVisible()

      await swipeRight(page)
      await page.waitForTimeout(200)
      await expect(shown, 'No photo before the first').toHaveAttribute('alt', `Photo 1 of 3, ${albumName}`)

      await swipeLeft(page)
      await expect(shown).toHaveAttribute('alt', `Photo 2 of 3, ${albumName}`)
      await expect(shown).toHaveAttribute('src', `${base}/album-photos/${order[1]}`)
      await expect(dialog).toContainText('Photo 2 of 3')

      await swipeLeft(page, 30)
      await page.waitForTimeout(200)
      await expect(shown, 'A short move is not a swipe').toHaveAttribute('alt', `Photo 2 of 3, ${albumName}`)
      const middle = centre(page)
      await swipe(page, middle, { x: middle.x - 60, y: middle.y + 150 })
      await page.waitForTimeout(200)
      await expect(shown, 'A mostly vertical move is not a swipe').toHaveAttribute('alt', `Photo 2 of 3, ${albumName}`)

      await swipeLeft(page)
      await expect(shown).toHaveAttribute('alt', `Photo 3 of 3, ${albumName}`)
      await swipeLeft(page)
      await page.waitForTimeout(200)
      await expect(shown, 'No photo after the last, and no wrap').toHaveAttribute('alt', `Photo 3 of 3, ${albumName}`)
      await swipeRight(page)
      await expect(shown).toHaveAttribute('alt', `Photo 2 of 3, ${albumName}`)

      // Chromium treats a tap during the fling a quick swipe starts as stopping the fling, with no click, as on a real phone.
      await page.waitForTimeout(1000)
      const url = page.url()
      await dialog.getByRole('button', { name: 'Close', exact: true }).tap()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      expect(page.url()).toBe(url)
      await expect(region.getByRole('button', { name: `Photo 2 of 3, ${albumName}`, exact: true })).toBeFocused()
      await expect(region.locator('img')).toHaveCount(3)
    } finally { await cleanup(request) }
  })
})

test('on a phone the viewer loads the web copy of the photo shown and its neighbours only', async ({ page, request }) => {
  test.setTimeout(180_000)
  try {
    const { id, order } = await newAlbumWithPhotos(request, 50)
    const albumName = await albumTitle(request, id)
    await page.setViewportSize({ width: 390, height: 844 })
    const webCopies = webCopyRequests(page)
    await page.goto(`/gallery/album?id=${id}`)
    const region = page.getByRole('region', { name: 'Photos' })
    await expect(region.locator('img')).toHaveCount(50)
    await page.waitForLoadState('networkidle')
    expect(webCopies, 'No web copies before the viewer opens').toEqual([])

    await region.getByRole('button', { name: `Photo 1 of 50, ${albumName}`, exact: true }).click()
    await expect.poll(() => viewerImagesLoaded(page)).toBe(true)
    expect(webCopies.map(photoId).sort()).toEqual([order[0], order[1]].sort())

    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('dialog').getByRole('img')).toHaveAttribute('alt', `Photo 2 of 50, ${albumName}`)
    await expect.poll(() => viewerImagesLoaded(page)).toBe(true)
    expect(webCopies.map(photoId).sort(), 'A step adds at most one web copy').toEqual([order[0], order[1], order[2]].sort())
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)

    webCopies.length = 0
    await region.getByRole('button', { name: `Photo 25 of 50, ${albumName}`, exact: true }).click()
    await expect.poll(() => viewerImagesLoaded(page)).toBe(true)
    expect(webCopies.map(photoId).sort(), 'A middle photo loads itself and its two neighbours').toEqual([order[23], order[24], order[25]].sort())
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => viewerImagesLoaded(page)).toBe(true)
    expect(webCopies.map(photoId).sort()).toEqual([order[23], order[24], order[25], order[26]].sort())
    await expect(page.getByRole('dialog').locator('.stage img')).toHaveCount(3)
  } finally { await cleanup(request) }
})

test('on a phone, closing the viewer after an off-screen photo keeps the album scroll and focuses the opener', async ({ page, request }) => {
  test.setTimeout(120_000)
  try {
    const { id } = await newAlbumWithPhotos(request, 16)
    const albumName = await albumTitle(request, id)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/gallery/album?id=${id}`)
    const region = page.getByRole('region', { name: 'Photos' })
    await expect(region.locator('img')).toHaveCount(16)
    const thumb = (n: number) => region.getByRole('button', { name: `Photo ${n} of 16, ${albumName}`, exact: true })

    for (const close of ['Escape', 'Close'] as const) {
      await page.evaluate(() => window.scrollTo(0, 0))
      const scrollBefore = await page.evaluate(() => window.scrollY)
      await thumb(1).click()
      const dialog = page.getByRole('dialog', { name: albumName })
      for (let step = 0; step < 11; step += 1) await page.keyboard.press('ArrowRight')
      await expect(dialog.getByRole('img')).toHaveAttribute('alt', `Photo 12 of 16, ${albumName}`)
      expect(await thumb(12).evaluate((button) => button.getBoundingClientRect().top > window.innerHeight), 'Photo 12 is below the screen').toBe(true)
      if (close === 'Escape') await page.keyboard.press('Escape')
      else await dialog.getByRole('button', { name: 'Close', exact: true }).click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(thumb(1), `${close}: focus returns to the visible opener`).toBeFocused()
      await page.waitForTimeout(200)
      expect(await page.evaluate(() => window.scrollY), `${close}: the album does not scroll`).toBe(scrollBefore)
    }
  } finally { await cleanup(request) }
})

test('at 320 by 256 (400% zoom) the viewer with a 255-character wide title keeps its controls and the photo in view', async ({ page, request }) => {
  try {
    const longTitle = `${'W'.repeat(243)}${randomBytes(6).toString('hex')}`
    expect(longTitle).toHaveLength(255)
    const { id } = await newAlbumWithPhotos(request, 3, { title: longTitle })
    await page.setViewportSize({ width: 320, height: 256 })
    await page.goto(`/gallery/album?id=${id}`)
    await page.getByRole('region', { name: 'Photos' }).getByRole('button', { name: `Photo 2 of 3, ${longTitle}`, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: longTitle })
    await expect.poll(() => viewerImagesLoaded(page)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)

    for (const name of ['Close', 'Previous photo', 'Next photo']) {
      const control = await dialog.getByRole('button', { name, exact: true }).boundingBox()
      expect(control!.height, name).toBeGreaterThanOrEqual(44)
      expect(control!.y, name).toBeGreaterThanOrEqual(0)
      expect(control!.y + control!.height, name).toBeLessThanOrEqual(256)
      expect(control!.x, name).toBeGreaterThanOrEqual(0)
      expect(control!.x + control!.width, name).toBeLessThanOrEqual(320)
    }
    const caption = await dialog.getByText('Photo 2 of 3', { exact: true }).boundingBox()
    expect(caption!.y + caption!.height).toBeLessThanOrEqual(256)
    const photo = await dialog.getByRole('img').boundingBox()
    expect(photo!.height, 'The photo keeps some space').toBeGreaterThanOrEqual(48)
    expect(photo!.y).toBeGreaterThanOrEqual(0)
    expect(photo!.y + photo!.height).toBeLessThanOrEqual(256)

    // The title is not cut off: it scrolls in place, and keyboard users can reach it to scroll it.
    const title = dialog.getByText(longTitle, { exact: true })
    const titleBox = await title.boundingBox()
    expect(titleBox!.y).toBeGreaterThanOrEqual(0)
    expect(titleBox!.y + titleBox!.height).toBeLessThanOrEqual(256)
    expect(await title.evaluate((element) => getComputedStyle(element).overflowY)).toBe('auto')
    expect(await title.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
    await expect(dialog.getByRole('button', { name: 'Close', exact: true }), 'The viewer opens with focus on Close').toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(title, 'The scrolling title takes keyboard focus').toBeFocused()
    expect(await title.evaluate((element) => getComputedStyle(element).outlineStyle !== 'none'), 'Its focus is visible').toBe(true)
    expect(await title.evaluate((element) => {
      element.scrollTop = element.scrollHeight
      return element.scrollTop + element.clientHeight >= element.scrollHeight - 1
    }), 'The end of the title can be scrolled into view').toBe(true)
  } finally { await cleanup(request) }
})

test('at 390 by 844 the viewer shows the whole of a 255-character wide title', async ({ page, request }) => {
  try {
    const longTitle = `${'W'.repeat(243)}${randomBytes(6).toString('hex')}`
    const { id } = await newAlbumWithPhotos(request, 3, { title: longTitle })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/gallery/album?id=${id}`)
    await page.getByRole('region', { name: 'Photos' }).getByRole('button', { name: `Photo 2 of 3, ${longTitle}`, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: longTitle })
    await expect.poll(() => viewerImagesLoaded(page)).toBe(true)
    const title = dialog.getByText(longTitle, { exact: true })
    await expect(title).toBeVisible()
    expect(await title.evaluate((element) => element.scrollHeight <= element.clientHeight && element.scrollWidth <= element.clientWidth),
      'No part of the title is clipped').toBe(true)
    const box = await title.boundingBox()
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.y + box!.height).toBeLessThanOrEqual(844)
    await expect(title, 'A title that fits is not an extra tab stop').not.toHaveAttribute('tabindex')
    const stage = await dialog.getByRole('img').locator('..').boundingBox()
    expect(stage!.height, 'The photo keeps room').toBeGreaterThanOrEqual(200)
    for (const name of ['Close', 'Previous photo', 'Next photo']) {
      const control = await dialog.getByRole('button', { name, exact: true }).boundingBox()
      expect(control!.y + control!.height, name).toBeLessThanOrEqual(844)
    }
  } finally { await cleanup(request) }
})

test('the open viewer reflows at 320px with a long unbroken title, keeps focus inside and visible', async ({ page, request }) => {
  try {
    const longTitle = `Viewer${'X'.repeat(200)}${randomBytes(6).toString('hex')}`
    const { id } = await newAlbumWithPhotos(request, 2, { title: longTitle })
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto(`/gallery/album?id=${id}`)
    await page.getByRole('region', { name: 'Photos' }).getByRole('button', { name: `Photo 1 of 2, ${longTitle}`, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: longTitle })
    await expect(dialog.getByRole('img')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)

    for (const name of ['Close', 'Previous photo', 'Next photo']) {
      const control = await dialog.getByRole('button', { name, exact: true }).boundingBox()
      expect(control!.width, name).toBeGreaterThanOrEqual(44)
      expect(control!.height, name).toBeGreaterThanOrEqual(44)
      expect(control!.x, name).toBeGreaterThanOrEqual(0)
      expect(control!.x + control!.width, name).toBeLessThanOrEqual(320)
    }

    for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key)
      const focus = await page.evaluate(() => {
        const focused = document.activeElement!
        const box = focused.getBoundingClientRect()
        const style = getComputedStyle(focused)
        return {
          inside: document.querySelector('dialog')!.contains(focused),
          outline: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2,
          onScreen: box.top >= 0 && box.bottom <= window.innerHeight && box.left >= 0 && box.right <= window.innerWidth,
        }
      })
      expect(focus, key).toEqual({ inside: true, outline: true, onScreen: true })
    }
  } finally { await cleanup(request) }
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`the open photo viewer meets WCAG AA with reduced motion ${reducedMotion}`, async ({ page, request }) => {
    try {
      const { id } = await newAlbumWithPhotos(request, 3)
      const albumName = await albumTitle(request, id)
      await page.emulateMedia({ reducedMotion })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(`/gallery/album?id=${id}`)
      await page.getByRole('region', { name: 'Photos' }).getByRole('button', { name: `Photo 2 of 3, ${albumName}`, exact: true }).click()
      const dialog = page.getByRole('dialog', { name: albumName })
      await expect.poll(() => viewerImagesLoaded(page)).toBe(true)
      const violations = (await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()).violations
      expect(violations).toEqual([])

      await page.keyboard.press('ArrowRight')
      const shown = dialog.getByRole('img')
      await expect(shown).toHaveAttribute('alt', `Photo 3 of 3, ${albumName}`)
      if (reducedMotion === 'reduce') {
        const motion = await shown.evaluate((image) => {
          const style = getComputedStyle(image)
          return { animation: style.animationName, transition: style.transitionDuration, running: image.getAnimations().length }
        })
        expect(motion, 'The photo changes with no slide or fade').toEqual({ animation: 'none', transition: '0s', running: 0 })
      }
      await expect(shown).toHaveCSS('opacity', '1')
    } finally { await cleanup(request) }
  })
}

test.describe('with scripts off, the album page', () => {
  test.use({ javaScriptEnabled: false })

  test('has no viewer markup', async ({ page }) => {
    await page.goto('/gallery/album?id=1')
    await expect(page.getByRole('region', { name: 'Photos' }).locator('noscript p')).toHaveText('Turn on JavaScript to see the photos.')
    await expect(page.locator('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Photo / })).toHaveCount(0)
  })
})

// Highlights: YouTube links staff add to an album, played in place behind a click-to-load facade.

const firstVideo = 'Hl1ght0nE_a'
const secondVideo = 'hL2-ghtTwo_'
const twoHighlights = [
  { title: 'Final v Kasese', url: `https://www.youtube.com/watch?v=${firstVideo}&t=12s` },
  { title: null, url: `https://youtu.be/${secondVideo}` },
]

const THIRD_PARTY = [/(^|\.)youtube\.com$/, /(^|\.)youtube-nocookie\.com$/, /^youtu\.be$/, /(^|\.)ytimg\.com$/, /(^|\.)googlevideo\.com$/,
  /(^|\.)google\.com$/, /(^|\.)gstatic\.com$/, /(^|\.)doubleclick\.net$/]
const isThirdParty = (url: URL) => THIRD_PARTY.some((host) => host.test(url.hostname))
const STUB_PLAYER = '<!doctype html><html lang="en"><head><title>Stub player</title></head><body><main><h1>Stub player</h1></main></body></html>'

/**
 * Logs every request the page makes to YouTube or Google hosts. The nocookie embed is answered by a local stub page and
 * anything else on those hosts is aborted, so the tests never reach YouTube.
 */
async function youtubeRequests(page: Page): Promise<string[]> {
  const log: string[] = []
  page.on('request', (request) => {
    if (isThirdParty(new URL(request.url()))) log.push(request.url())
  })
  await page.route(isThirdParty, (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'www.youtube-nocookie.com' && url.pathname.startsWith('/embed/')) {
      return route.fulfill({ contentType: 'text/html', body: STUB_PLAYER })
    }
    return route.abort()
  })
  return log
}

test('an album plays a YouTube highlight in place, loading nothing from YouTube until a visitor chooses to play', async ({ page, request }) => {
  try {
    const { id } = await newAlbumWithPhotos(request, 2, { description: 'Cup final', highlights: twoHighlights })
    const albumName = await albumTitle(request, id)
    const thirdParty = await youtubeRequests(page)
    await page.goto(`/gallery/album?id=${id}`)
    const region = page.getByRole('region', { name: 'Photos' })
    const heading = region.getByRole('heading', { level: 2, name: 'Highlights', exact: true })
    await expect(heading).toBeVisible()
    // Navy on the white album panel, not the global white heading colour.
    await expect(heading).toHaveCSS('color', 'rgb(12, 20, 50)')
    await expect(region).toHaveCSS('background-color', 'rgb(255, 255, 255)')

    // The heading comes after the description and before the photo grid.
    const order = await page.evaluate(() => {
      const nodes = [document.querySelector('.description'), [...document.querySelectorAll('h2')].find((h) => h.textContent === 'Highlights'), document.querySelector('.photos')]
      return nodes.slice(1).map((node, index) => Boolean(nodes[index]!.compareDocumentPosition(node!) & Node.DOCUMENT_POSITION_FOLLOWING))
    })
    expect(order).toEqual([true, true])

    const first = region.getByRole('button', { name: 'Play highlight: Final v Kasese', exact: true })
    const second = region.getByRole('button', { name: 'Play highlight 2 of 2', exact: true })
    await expect(first).toBeVisible()
    await expect(second).toBeVisible()
    await expect(first).toHaveAttribute('type', 'button')
    await expect(first.locator('..')).toHaveCSS('aspect-ratio', '16 / 9')
    const watch = region.getByRole('link', { name: 'Watch on YouTube', exact: true })
    expect(await watch.evaluateAll((links) => links.map((link) => link.getAttribute('href')))).toEqual([
      `https://www.youtube.com/watch?v=${firstVideo}`, `https://www.youtube.com/watch?v=${secondVideo}`,
    ])

    // The photos are unchanged by the highlights.
    await expect(region.locator('img')).toHaveCount(2)
    await expect(region.getByRole('button', { name: /^Photo / })).toHaveCount(2)
    await expect(region.getByRole('button', { name: `Photo 1 of 2, ${albumName}`, exact: true })).toBeVisible()

    await page.waitForLoadState('networkidle')
    expect(thirdParty, 'Nothing from YouTube or Google before play').toEqual([])
    await expect(page.locator('iframe')).toHaveCount(0)

    const url = page.url()
    await first.focus()
    await page.keyboard.press('Enter')
    const frame = region.locator('iframe')
    await expect(frame).toHaveCount(1)
    await expect(frame).toHaveAttribute('src', `https://www.youtube-nocookie.com/embed/${firstVideo}?autoplay=1&rel=0`)
    await expect(frame).toBeFocused()
    await expect(first).toHaveCount(0)
    await expect(second, 'The other highlight stays a button').toBeVisible()
    expect(page.url()).toBe(url)
    await expect(page.frameLocator('iframe').getByRole('heading', { name: 'Stub player' })).toBeVisible()
    expect(thirdParty, 'One embed request, for the chosen highlight only').toEqual([`https://www.youtube-nocookie.com/embed/${firstVideo}?autoplay=1&rel=0`])

    await expect(frame).toHaveAttribute('title', 'YouTube player: Final v Kasese')
    await expect(frame).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
    await expect(frame).toHaveAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen')
    await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox')
    expect(await frame.getAttribute('sandbox')).not.toContain('allow-top-navigation')

    // Space plays the second highlight too.
    await second.focus()
    await page.keyboard.press('Space')
    await expect(region.locator('iframe')).toHaveCount(2)
    await expect(region.locator('iframe').nth(1)).toHaveAttribute('src', `https://www.youtube-nocookie.com/embed/${secondVideo}?autoplay=1&rel=0`)
    await expect(region.locator('iframe').nth(1)).toHaveAttribute('title', 'YouTube player: highlight 2 of 2')
    await expect(region.locator('iframe').nth(1)).toBeFocused()
    expect(page.url()).toBe(url)

    // The photo viewer still opens as before.
    await expect(region.locator('img')).toHaveCount(2)
    await region.getByRole('button', { name: `Photo 1 of 2, ${albumName}`, exact: true }).click()
    await expect(page.getByRole('dialog', { name: albumName }).getByRole('img')).toHaveAttribute('alt', `Photo 1 of 2, ${albumName}`)
  } finally { await cleanup(request) }
})

test('a click plays a highlight in place', async ({ page, request }) => {
  try {
    const { id } = await newAlbumWithPhotos(request, 1, { highlights: twoHighlights })
    const thirdParty = await youtubeRequests(page)
    await page.goto(`/gallery/album?id=${id}`)
    const url = page.url()
    await page.getByRole('button', { name: 'Play highlight 2 of 2', exact: true }).click()
    const frame = page.locator('iframe')
    await expect(frame).toHaveCount(1)
    await expect(frame).toHaveAttribute('src', `https://www.youtube-nocookie.com/embed/${secondVideo}?autoplay=1&rel=0`)
    await expect(frame).toBeFocused()
    await expect(page.getByRole('button', { name: 'Play highlight: Final v Kasese', exact: true })).toBeVisible()
    expect(page.url()).toBe(url)
    expect(thirdParty).toEqual([`https://www.youtube-nocookie.com/embed/${secondVideo}?autoplay=1&rel=0`])
  } finally { await cleanup(request) }
})

for (const highlights of [[], null]) {
  test(`an album with highlights ${JSON.stringify(highlights)} shows no video player`, async ({ page, request }) => {
    try {
      const { id } = await newAlbumWithPhotos(request, 1, { highlights })
      await page.goto(`/gallery/album?id=${id}`)
      const region = page.getByRole('region', { name: 'Photos' })
      await expect(region.locator('img')).toHaveCount(1)
      await expect(page.getByRole('heading', { name: 'Highlights' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: /^Play highlight/ })).toHaveCount(0)
      await expect(page.getByRole('link', { name: 'Watch on YouTube' })).toHaveCount(0)
      await expect(page.locator('iframe')).toHaveCount(0)
      await expect(page.locator('.highlights')).toHaveCount(0)
    } finally { await cleanup(request) }
  })
}

test('a highlight title with markup shows as plain text', async ({ page }) => {
  const markup = '<script>window.hacked=1</script><img src=x onerror="window.hacked=2">"quoted"'
  await page.route(`${base}/items/albums?**`, (route) => route.fulfill({ json: { data: [
    { id: 7, title: 'Stub album', kind: 'match', date: '2099-12-06', description: null, photos: [], highlights: [
      { title: markup, url: `https://www.youtube.com/watch?v=${firstVideo}` },
      { title: 'Bad link', url: 'javascript:alert(1)' },
    ] },
  ] } }))
  const thirdParty = await youtubeRequests(page)
  await page.goto('/gallery/album?id=7')
  const region = page.getByRole('region', { name: 'Photos' })
  const button = region.getByRole('button', { name: `Play highlight: ${markup}`, exact: true })
  await expect(button).toBeVisible()
  await expect(button).toContainText(markup)
  await expect(region.getByRole('button', { name: /^Play highlight/ }), 'The invalid link is dropped').toHaveCount(1)
  await expect(region.locator('img')).toHaveCount(0)
  await expect(region.locator('script')).toHaveCount(0)
  await button.click()
  await expect(region.locator('iframe')).toHaveAttribute('title', `YouTube player: ${markup}`)
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined()
  expect(thirdParty).toEqual([`https://www.youtube-nocookie.com/embed/${firstVideo}?autoplay=1&rel=0`])
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`an album with highlights meets WCAG AA before and after play with reduced motion ${reducedMotion}`, async ({ page, request }) => {
    try {
      const { id } = await newAlbumWithPhotos(request, 2, { description: 'Finals day', highlights: twoHighlights })
      await youtubeRequests(page)
      await page.emulateMedia({ reducedMotion })
      const analyse = async () => (await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()).violations
      await page.goto(`/gallery/album?id=${id}`)
      const play = page.getByRole('button', { name: 'Play highlight: Final v Kasese', exact: true })
      await expect(play).toBeVisible()
      await expect.poll(() => loadedImages(page)).toBeGreaterThan(0)
      expect(await analyse()).toEqual([])
      const motion = await play.evaluate((button) => {
        const style = getComputedStyle(button)
        return { animation: style.animationName, transition: style.transitionDuration, running: document.getAnimations().length }
      })
      expect(motion, 'Nothing animates').toEqual({ animation: 'none', transition: '0s', running: 0 })

      await play.click()
      await expect(page.frameLocator('iframe').getByRole('heading', { name: 'Stub player' })).toBeVisible()
      expect(await analyse()).toEqual([])
    } finally { await cleanup(request) }
  })
}

test('an album with highlights reflows at 320px before and after play', async ({ page, request }) => {
  try {
    const longTitle = `Highlight${'X'.repeat(200)}`
    const { id } = await newAlbumWithPhotos(request, 1, { highlights: [{ title: longTitle, url: `https://youtu.be/${firstVideo}` }] })
    await youtubeRequests(page)
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto(`/gallery/album?id=${id}`)
    const play = page.getByRole('button', { name: `Play highlight: ${longTitle}`, exact: true })
    await expect(play).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    const box = await play.locator('..').boundingBox()
    const region = await page.getByRole('region', { name: 'Photos' }).boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(region!.x)
    expect(box!.x + box!.width).toBeLessThanOrEqual(region!.x + region!.width)
    const button = await play.boundingBox()
    expect(Math.abs(box!.height - (box!.width * 9) / 16), 'The box is 16:9').toBeLessThanOrEqual(1)
    expect(Math.abs(button!.height - box!.height), 'The play button fills the 16:9 box').toBeLessThanOrEqual(1)
    expect(Math.abs(button!.width - box!.width)).toBeLessThanOrEqual(1)
    // Page position, as focusing the player may scroll the viewport.
    const watchTop = () => page.getByRole('link', { name: 'Watch on YouTube', exact: true })
      .evaluate((link) => link.getBoundingClientRect().top + window.scrollY)
    const watchBefore = await watchTop()

    await play.click()
    const frame = await page.locator('iframe').boundingBox()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    expect(Math.abs(frame!.height - (frame!.width * 9) / 16)).toBeLessThanOrEqual(1)
    expect(Math.abs(frame!.height - button!.height), 'The player is the same size as the button it replaced').toBeLessThanOrEqual(1)
    const watchAfter = await watchTop()
    expect(Math.abs(watchAfter - watchBefore), 'Content below does not move on play').toBeLessThanOrEqual(1)
  } finally { await cleanup(request) }
})

test('at 1280px the highlight play button has a visible focus ring below the sticky header', async ({ page, request }) => {
  try {
    const { id } = await newAlbumWithPhotos(request, 12, { description: 'A long album', highlights: twoHighlights })
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(`/gallery/album?id=${id}`)
    const play = page.getByRole('button', { name: 'Play highlight 2 of 2', exact: true })
    await expect(play).toBeVisible()
    // Scroll past the button, then reach it backwards with the keyboard, as the sticky header could cover it.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.getByRole('region', { name: 'Photos' }).getByRole('button', { name: /^Photo 1 of 12/ }).focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Shift+Tab')
    await expect(play).toBeFocused()
    const focus = await play.evaluate((button) => {
      const style = getComputedStyle(button)
      return {
        top: button.getBoundingClientRect().top,
        headerBottom: document.querySelector('header')!.getBoundingClientRect().bottom,
        outline: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2,
        colour: style.outlineColor,
        ring: parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset),
      }
    })
    expect(focus.outline).toBe(true)
    expect(focus.colour, 'A navy focus ring on white').toBe('rgb(12, 20, 50)')
    expect(focus.top - focus.ring, 'The whole focus ring is below the header').toBeGreaterThanOrEqual(focus.headerBottom)
  } finally { await cleanup(request) }
})

test.describe('with scripts off, an album page', () => {
  test.use({ javaScriptEnabled: false })

  test('has no highlight player', async ({ page }) => {
    const thirdParty = await youtubeRequests(page)
    await page.goto('/gallery/album?id=1')
    await expect(page.getByRole('region', { name: 'Photos' }).locator('noscript p')).toHaveText('Turn on JavaScript to see the photos.')
    await expect(page.locator('iframe')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Play highlight/ })).toHaveCount(0)
    expect(thirdParty).toEqual([])
  })
})
