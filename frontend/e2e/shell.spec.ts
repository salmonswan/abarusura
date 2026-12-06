import { expect, test } from '@playwright/test'
import { buildYear } from './support/build-year'

const pages = [
  { path: '/', title: 'Abarusura RFC' },
  { path: '/story', title: 'Our story · Abarusura RFC', kicker: 'SINCE 2025' },
  { path: '/fixtures', title: 'Fixtures and results · Abarusura RFC', kicker: 'SEASON 2026/27' },
  { path: '/gallery', title: 'Gallery · Abarusura RFC', kicker: 'MATCH DAYS AND EVENTS' },
  { path: '/gallery/album', title: 'Album · Abarusura RFC' },
  { path: '/academy', title: 'Academy · Abarusura RFC', kicker: '5 PRIMARY · 3 SECONDARY SCHOOLS' },
  { path: '/kabalega-7s', title: 'Kabalega 7s · Abarusura RFC', kicker: 'OUR TOURNAMENT' },
  { path: '/partners', title: 'Partners · Abarusura RFC', kicker: 'HOIMA' },
]

for (const { path, title, kicker } of pages) {
  test(`${path} has the shared shell and page title`, async ({ page }) => {
    await page.goto(path)
    await expect(page).toHaveTitle(title)
    const header = page.getByRole('banner')
    await expect(header).toHaveCount(1)
    const home = header.getByRole('link', { name: 'Abarusura RFC', exact: true })
    await expect(home).toHaveCount(1)
    await expect(home).toHaveAttribute('href', '/')
    const nav = header.getByRole('navigation', { name: 'Main' })
    await expect(nav.getByRole('link')).toHaveText([
      'Our story', 'Fixtures', 'Gallery', 'Academy', 'Kabalega 7s', 'Partners',
    ])
    const hrefs = await nav.getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
    expect(hrefs).toEqual(['/story', '/fixtures', '/gallery', '/academy', '/kabalega-7s', '/partners'])
    await expect(header.getByRole('link', { name: 'Join the club', exact: true })).toHaveAttribute('href', '/story')
    await expect(page.getByRole('contentinfo')).toHaveText(`© ${buildYear} Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima, Uganda`)
    if (kicker) {
      const stripe = page.locator('.stripe')
      await expect(stripe).toHaveCount(1)
      await expect(stripe).toHaveCSS('height', '12px')
      await expect(stripe).toHaveCSS('background-image', /repeating-linear-gradient/)
      await expect(page.locator('.kicker')).toHaveText(kicker)
      await expect(page.locator('.kicker')).toHaveCSS('color', 'rgb(247, 37, 41)')
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title.split(' · ')[0])
    }
  })

  test(`${path} starts keyboard navigation with the skip link`, async ({ page }) => {
    await page.goto(path)
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('#main')).toBeFocused()
  })
}

// The browser clock is set to a year before and a year after the build, so a footer that
// takes the visitor's year during or after hydration would show the wrong year here.
for (const offset of [-3, 3]) {
  test(`footer keeps the build year when the browser clock is ${offset > 0 ? 'ahead' : 'behind'} by ${Math.abs(offset)} years`, async ({ page }) => {
    const visitorYear = Number(buildYear) + offset
    await page.clock.setSystemTime(new Date(`${visitorYear}-06-15T09:00:00Z`))
    const footerLine = `© ${buildYear} Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima, Uganda`
    const documents: string[] = []
    page.on('request', (request) => {
      if (request.resourceType() === 'document') documents.push(new URL(request.url()).pathname)
    })

    await page.goto('/story')
    expect(await page.evaluate(() => new Date().getFullYear())).toBe(visitorYear)
    await expect(page.getByRole('contentinfo')).toHaveText(footerLine)

    // A client-side navigation only happens once the page has hydrated.
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Fixtures', exact: true }).click()
    await expect(page).toHaveTitle('Fixtures and results · Abarusura RFC')
    expect(documents).toEqual(['/story'])
    await expect(page.getByRole('contentinfo')).toHaveText(footerLine)
  })
}

test('all eight page titles are different', async ({ page }) => {
  const titles = []
  for (const { path } of pages) {
    await page.goto(path)
    titles.push(await page.title())
  }
  expect(titles[0]).toBe('Abarusura RFC')
  expect(new Set(titles).size).toBe(8)
})

test('Oswald is served locally without Google Fonts requests', async ({ page }) => {
  const googleRequests: string[] = []
  page.on('request', (request) => {
    if (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(new URL(request.url()).hostname)) {
      googleRequests.push(request.url())
    }
  })
  const fontResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/fonts/oswald-latin-700-normal.woff2')
  await page.goto('/story')
  expect((await fontResponse).status()).toBe(200)
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready
    return document.fonts.check('700 20px Oswald')
  })
  expect(loaded).toBe(true)
  expect(googleRequests).toEqual([])
})

for (const { width, logo } of [
  { width: 320, logo: 64 },
  { width: 768, logo: 64 },
  { width: 960, logo: 72 },
  { width: 1280, logo: 72 },
]) {
  test(`header logo is ${logo}px on its white disc at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    const header = page.getByRole('banner')
    const img = header.getByRole('img', { name: 'Abarusura RFC', exact: true })
    await expect(img).toHaveAttribute('alt', 'Abarusura RFC')
    await expect(header.getByRole('link', { name: 'Abarusura RFC', exact: true })).toHaveCount(1)
    const box = await img.boundingBox()
    expect(box?.width).toBe(logo)
    expect(box?.height).toBe(logo)
    await expect(img).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(img).toHaveCSS('border-radius', '50%')
    await expect(img).toHaveCSS('padding', '3px')
    await expect(header.getByRole('link', { name: 'Join the club', exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)

    if (width >= 960) {
      await expect(header).toHaveCSS('position', 'sticky')
      const headerH = await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--header-h').trim())
      expect(headerH).toBe('93px')
      const headerBox = await header.boundingBox()
      expect(headerBox?.height).toBe(93)
      await expect(page.locator('html')).toHaveCSS('scroll-padding-top', '93px')
    }

    const path = testInfo.outputPath(`header-${width}px.png`)
    await header.screenshot({ path })
    await testInfo.attach(`header-${width}px`, { path, contentType: 'image/png' })
  })
}
