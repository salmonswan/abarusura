import { randomBytes } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { adminCredentials, base, headers, login } from './support/directus'
import { png } from './support/png'

// Journey: docs/journeys/open-the-site.md. Images are generated here, never real photos.

const albumIds = new Set<number>()
const fileIds = new Set<string>()
let admin = ''

const title = () => `Home album test ${randomBytes(6).toString('hex')}`
const fileA = '0b4a0c5e-8a5f-4f0e-9a51-6f3b1f0f8c11'

async function newFile(request: APIRequestContext): Promise<string> {
  const name = `home-album-test-${randomBytes(6).toString('hex')}.png`
  const response = await request.post(`${base}/files`, {
    headers: headers(admin),
    multipart: { title: name, file: { name, mimeType: 'image/png', buffer: png(64, 48) } },
  })
  expect(response.status(), await response.text()).toBe(200)
  const id = (await response.json()).data.id as string
  fileIds.add(id)
  return id
}

async function newAlbum(request: APIRequestContext, data: Record<string, unknown>): Promise<{ id: number; title: string }> {
  const name = title()
  const response = await request.post(`${base}/items/albums`, { headers: headers(admin), data: { title: name, kind: 'match', status: 'published', ...data } })
  expect(response.status(), await response.text()).toBe(200)
  const id = (await response.json()).data.id as number
  albumIds.add(id)
  return { id, title: name }
}

async function setStatus(request: APIRequestContext, id: number, status: 'draft' | 'published') {
  const response = await request.patch(`${base}/items/albums/${id}`, { headers: headers(admin), data: { status } })
  expect(response.status(), await response.text()).toBe(200)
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
  expect(failures, 'Remove every home album test album and file').toEqual([])
}

function addDays(date: string, days: number): string {
  const moment = new Date(`${date}T00:00:00Z`)
  moment.setUTCDate(moment.getUTCDate() + days)
  return moment.toISOString().slice(0, 10)
}

/**
 * A date later than every published album, including the 2099 albums other specs create while
 * this one runs, so the albums made here are the latest ones.
 */
async function laterThanAll(request: APIRequestContext): Promise<string> {
  const response = await request.get(`${base}/items/albums?fields=date&filter[status][_eq]=published&sort=-date&limit=1`)
  expect(response.status()).toBe(200)
  const newest = ((await response.json()).data as { date: string }[])[0]?.date ?? '2000-01-01'
  return addDays(newest > '2099-12-31' ? newest : '2099-12-31', 1)
}

const section = (page: Page) => page.getByRole('region', { name: 'Latest album' })

function albumRequests(page: Page): string[] {
  const log: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/items/albums')) log.push(request.url())
  })
  return log
}

async function expectRestOfHome(page: Page) {
  await expect(page.getByRole('heading', { level: 1, name: "Kabalega's warriors play rugby" })).toBeVisible()
  await expect(page.locator('.values li')).toHaveCount(5)
  await expect(page.locator('.story-links a')).toHaveCount(3)
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Gallery', exact: true })).toHaveAttribute('href', '/gallery')
}

test.describe.configure({ mode: 'serial' })
test.beforeAll(async ({ request }) => {
  const { email, password } = adminCredentials()
  admin = await login(request, email, password)
})
test.afterAll(async ({ request }) => {
  if (admin) await cleanup(request)
})

test('the home page features the published album with the newest date, whatever its type, and opens it', async ({ page, request }) => {
  try {
    const day = await laterThanAll(request)
    const file = await newFile(request)
    const otherFile = await newFile(request)
    await newAlbum(request, { kind: 'match', date: day })
    // Staff order puts `file` first although it was added second.
    const latest = await newAlbum(request, { kind: 'event', date: addDays(day, 1), photos: [
      { directus_files_id: otherFile, sort: 2 }, { directus_files_id: file, sort: 1 },
    ] })
    const draft = await newAlbum(request, { status: 'draft', date: addDays(day, 2) })

    const requests = albumRequests(page)
    await page.goto('/')
    const region = section(page)
    await expect(region.getByRole('heading', { level: 2, name: 'Latest album' })).toBeVisible()
    const card = region.getByRole('link')
    await expect(card).toHaveCount(1)
    await expect(card).toContainText(latest.title)
    await expect(card).not.toContainText(draft.title)
    await expect(card).toHaveAttribute('href', `/gallery/album?id=${latest.id}`)
    await expect(card).toContainText('Event')
    const time = card.locator('time')
    await expect(time).toHaveAttribute('datetime', addDays(day, 1))
    const expectedDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kampala', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
      .format(new Date(`${addDays(day, 1)}T12:00:00+03:00`)).replace(',', '')
    await expect(time).toHaveText(expectedDay)
    const cover = card.locator('img')
    await expect(cover).toHaveAttribute('loading', 'lazy')
    await expect(cover).toHaveAttribute('src', `${base}/album-photos/${file}?size=thumb`)
    await expect(cover).toHaveAttribute('alt', '')

    expect(requests, 'One small album request').toHaveLength(1)
    const params = new URL(requests[0]!).searchParams
    expect(params.get('limit')).toBe('1')
    expect(params.get('deep[photos][_limit]')).toBe('1')
    expect(params.get('sort')).toBe('-date,id')

    await card.click()
    await expect(page).toHaveURL(new RegExp(`/gallery/album\\?id=${latest.id}$`))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(latest.title)
  } finally { await cleanup(request) }
})

test('on a shared newest date the album with the lower id is featured, and without photos it has no cover', async ({ page, request }) => {
  try {
    const day = await laterThanAll(request)
    const first = await newAlbum(request, { kind: 'event', date: day })
    const second = await newAlbum(request, { kind: 'match', date: day })
    expect(first.id).toBeLessThan(second.id)
    await page.goto('/')
    const card = section(page).getByRole('link')
    await expect(card).toContainText(first.title)
    await expect(card).not.toContainText(second.title)
    await expect(card.locator('img')).toHaveCount(0)
  } finally { await cleanup(request) }
})

test('publishing a newer album features it on the next load, and setting it back to draft brings the previous one back', async ({ page, request }) => {
  try {
    const day = await laterThanAll(request)
    const a = await newAlbum(request, { date: day })
    await page.goto('/')
    const card = section(page).getByRole('link')
    await expect(card).toContainText(a.title)

    const b = await newAlbum(request, { status: 'draft', kind: 'event', date: addDays(day, 1) })
    await page.reload()
    await expect(card).toContainText(a.title)

    await setStatus(request, b.id, 'published')
    await page.reload()
    await expect(card).toContainText(b.title)
    await expect(card).toHaveAttribute('href', `/gallery/album?id=${b.id}`)

    await setStatus(request, b.id, 'draft')
    await page.reload()
    await expect(card).toContainText(a.title)
  } finally { await cleanup(request) }
})

test('with no published album the home page shows no album section and works as before', async ({ page }) => {
  await page.route(`${base}/items/albums?**`, (route) => route.fulfill({ json: { data: [] } }))
  const done = page.waitForResponse((response) => response.url().startsWith(`${base}/items/albums?`))
  await page.goto('/')
  await done
  await expectRestOfHome(page)
  await expect(page.getByRole('heading', { name: 'Latest album' })).toHaveCount(0)
  await expect(section(page)).toHaveCount(0)
})

for (const failure of ['a server error', 'a network failure'] as const) {
  test(`with ${failure} from the CMS the album section stays hidden and the home page works`, async ({ page }) => {
    let asked = false
    await page.route(`${base}/items/albums?**`, (route) => {
      asked = true
      return failure === 'a server error' ? route.fulfill({ status: 500, json: {} }) : route.abort()
    })
    await page.goto('/')
    await expect.poll(() => asked).toBe(true)
    await expectRestOfHome(page)
    await expect(page.getByRole('heading', { name: 'Latest album' })).toHaveCount(0)
    await expect(section(page)).toHaveCount(0)
  })
}

test.describe('with a stubbed album with a long title', () => {
  const longTitle = `Album${'X'.repeat(200)} Kabalega 7s finals day`

  test.beforeEach(async ({ page }) => {
    await page.route(`${base}/items/albums?**`, (route) => route.fulfill({ json: { data: [
      { id: 7, title: longTitle, kind: 'event', date: '2099-12-06', photos: [{ directus_files_id: fileA }] },
    ] } }))
    await page.route(`${base}/album-photos/**`, (route) => route.fulfill({ contentType: 'image/png', body: png(64, 48) }))
  })

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test(`the home page meets WCAG AA with reduced motion ${reducedMotion}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion })
      await page.goto('/')
      await expect(section(page).getByRole('link')).toContainText(longTitle)
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()
      expect(violations).toEqual([])
    })
  }

  test('the section sits between the values and the story links', async ({ page }) => {
    await page.goto('/')
    await expect(section(page)).toBeVisible()
    const order = await page.evaluate(() => {
      const values = document.querySelector('.values')!
      const album = document.querySelector('.latest-album')!
      const stories = document.querySelector('.story-links')!
      return [
        Boolean(values.compareDocumentPosition(album) & Node.DOCUMENT_POSITION_FOLLOWING),
        Boolean(album.compareDocumentPosition(stories) & Node.DOCUMENT_POSITION_FOLLOWING),
      ]
    })
    expect(order).toEqual([true, true])
  })

  test('the home page reflows at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/')
    await expect(section(page).getByRole('link')).toContainText(longTitle)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })

  test('the album link shows a focus ring below the sticky header', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    const card = section(page).getByRole('link')
    await expect(card).toBeVisible()
    let reached = false
    for (let step = 0; step < 80 && !reached; step += 1) {
      await page.keyboard.press('Tab')
      reached = await card.evaluate((link) => link === document.activeElement)
    }
    expect(reached, 'The album link is reached with the keyboard').toBe(true)
    const bounds = await card.evaluate((link) => ({
      top: link.getBoundingClientRect().top,
      bottom: link.getBoundingClientRect().bottom,
      headerBottom: document.querySelector('header')!.getBoundingClientRect().bottom,
      viewport: window.innerHeight,
    }))
    expect(bounds.top).toBeGreaterThanOrEqual(bounds.headerBottom)
    expect(bounds.top).toBeLessThan(bounds.viewport)
    await expect(card).toHaveCSS('outline-style', 'solid')
    await expect(card).toHaveCSS('outline-width', '3px')
    await expect(card).toHaveCSS('outline-color', 'rgb(255, 255, 255)')
  })
})

test.describe('with scripts off', () => {
  test.use({ javaScriptEnabled: false })

  test('the home page shows no album section and the Gallery link still works', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Latest album' })).toHaveCount(0)
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Gallery', exact: true }).click()
    await expect(page).toHaveURL(/\/gallery$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gallery')
  })
})
