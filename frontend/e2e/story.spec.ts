import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const headings = ['The Abarusura', 'Seven social workers', 'The academy', 'The Kabalega 7s']
const pictureNames = ['Abarusura RFC', "Abarusura women's side running in attack", 'Players smiling before a match', 'A ball carrier breaks through']

async function axe(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(violations).toEqual([])
}

async function reachStep(page: Page, index: number) {
  await page.locator('.story .step').nth(index).evaluate((element) => {
    window.scrollTo(0, window.scrollY + element.getBoundingClientRect().top - 160)
  })
  await expect(page.locator('.story .step').nth(index)).toHaveAttribute('aria-current', 'step')
}

async function ballPosition(page: Page) {
  return page.locator('.story .ball').evaluate((element) => parseFloat((element as HTMLElement).style.top))
}

test.use({ viewport: { width: 1280, height: 800 } })
test.beforeEach(async ({ page }) => {
  await page.route('**/images/*.jpg', (route) => route.fulfill({ status: 404, body: '' }))
})

test('story chapters and training invitation follow reading order', async ({ page }) => {
  await page.goto('/story')
  await expect(page.locator('main h2')).toHaveText([...headings, 'Run with the warriors'])
  await expect(page.getByText('TRY LINE', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Come to training' })).toHaveAttribute('href', '/fixtures')
  await axe(page)
})

test('page header kicker stays unique and the end band keeps readable kicker typography', async ({ page }) => {
  await page.goto('/story')
  await expect(page.locator('.kicker')).toHaveCount(1)
  await expect(page.locator('.kicker')).toHaveText('SINCE 2025')
  const band = page.getByRole('region', { name: 'Run with the warriors' })
  const kicker = band.getByText('TRY LINE', { exact: true })
  await expect(kicker).toBeVisible()
  await expect(band).toHaveCSS('background-color', 'rgb(230, 37, 41)')
  await expect(kicker).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(kicker).toHaveCSS('font-size', '13px')
  await expect(kicker).toHaveCSS('font-weight', '700')
  await expect(kicker).toHaveCSS('letter-spacing', '3.25px')
  await expect(kicker).toHaveCSS('text-transform', 'uppercase')
  await expect(kicker).toHaveCSS('line-height', '20.8px')
  await axe(page)
})

test('scroll selects each chapter and its picture and advances the ball', async ({ page }) => {
  await page.goto('/story')
  let previous = -1
  for (let index = 0; index < headings.length; index++) {
    await reachStep(page, index)
    await expect(page.locator('.story [aria-current="step"]')).toHaveCount(1)
    await expect(page.locator('.story').getByRole('img', { name: pictureNames[index], exact: true })).toBeVisible()
    await expect(page.locator('.story').getByRole('img')).toHaveCount(1)
    const top = await ballPosition(page)
    expect(top).toBeGreaterThan(previous)
    previous = top
    await axe(page)
  }
})

test('academy count runs once and reaches eight within a second', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-29T12:00:00Z') })
  await page.goto('/story')
  await page.clock.pauseAt(new Date('2026-11-29T12:01:00Z'))
  await reachStep(page, 2)
  await expect(page.locator('.story .big')).toHaveText('0')
  await page.clock.runFor(1000)
  await expect(page.locator('.story .big')).toHaveText('8')
  await reachStep(page, 1)
  await reachStep(page, 2)
  await expect(page.locator('.story .big')).toHaveText('8')
})

test('reduced motion keeps eight and follows chapters without transitions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/story')
  let previous = -1
  for (let index = 0; index < headings.length; index++) {
    await reachStep(page, index)
    await expect(page.locator('.story .big')).toHaveText('8')
    expect(await page.locator('.story .step').nth(index).evaluate((element) => getComputedStyle(element).transitionDuration)).toBe('0s')
    const top = await ballPosition(page)
    expect(top).toBeGreaterThan(previous)
    previous = top
    await expect(page.locator('.story').getByRole('img', { name: pictureNames[index], exact: true })).toBeVisible()
  }
  await axe(page)
})

test('turning on reduced motion stops an academy count already running', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-29T12:00:00Z') })
  await page.goto('/story')
  await page.clock.pauseAt(new Date('2026-11-29T12:01:00Z'))
  await reachStep(page, 2)
  await expect(page.locator('.story .big')).toHaveText('0')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.story .big')).toHaveText('8')
  await page.clock.runFor(1000)
  await expect(page.locator('.story .big')).toHaveText('8')
})

test('scripts off leaves every chapter readable with eight and the logo', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 800 } })
  try {
    const page = await context.newPage()
    await page.route('**/images/*.jpg', (route) => route.fulfill({ status: 404, body: '' }))
    await page.goto('/story')
    await expect(page.locator('.story .step')).toHaveCount(4)
    for (const step of await page.locator('.story .step').all()) {
      await expect(step.locator('p')).toBeVisible()
      expect(await step.locator('p').evaluate((element) => getComputedStyle(element).color)).toBe('rgb(207, 211, 230)')
      expect(await step.evaluate((element) => getComputedStyle(element).opacity)).toBe('1')
    }
    await expect(page.locator('.story .big')).toHaveText('8')
    await expect(page.locator('.story').getByRole('img', { name: 'Abarusura RFC', exact: true })).toBeVisible()
    await expect(page.locator('.story').getByRole('img')).toHaveCount(1)
  } finally {
    await context.close()
  }
})

for (const width of [375, 320]) {
  test(`story pictures precede their text and reflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/story')
    await expect(page.locator('.story .scene')).toBeHidden()
    for (let index = 0; index < headings.length; index++) {
      const step = page.locator('.story .step').nth(index)
      const picture = step.getByRole('img', { name: pictureNames[index], exact: true })
      await expect(picture).toBeVisible()
      const pictureBox = (await picture.boundingBox())!
      const headingBox = (await step.locator('h2').boundingBox())!
      expect(pictureBox.y + pictureBox.height).toBeLessThanOrEqual(headingBox.y)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await axe(page)
  })
}

test('desktop stage sticks immediately below the header', async ({ page }) => {
  await page.goto('/story')
  await reachStep(page, 1)
  const stage = (await page.locator('.story .stage').boundingBox())!
  const header = (await page.locator('header').boundingBox())!
  expect(stage.y).toBeCloseTo(header.y + header.height, 0)
})

test('training link has a visible unobscured keyboard focus ring', async ({ page }) => {
  await page.goto('/story')
  const link = page.getByRole('link', { name: 'Come to training' })
  await link.focus()
  const ring = await link.evaluate((element) => {
    const style = getComputedStyle(element)
    return { width: style.outlineWidth, color: style.outlineColor, offset: style.outlineOffset }
  })
  expect(ring.width).toBe('3px')
  expect(ring.color).toBe('rgb(255, 255, 255)')
  expect(ring.offset).toBe('3px')
  const bounds = (await link.boundingBox())!
  const header = (await page.locator('header').boundingBox())!
  expect(bounds.y).toBeGreaterThanOrEqual(header.y + header.height)
})
