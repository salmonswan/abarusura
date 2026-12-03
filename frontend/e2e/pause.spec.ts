import { expect, test, type Page } from '@playwright/test'

const firstAlt = "Abarusura women's side running in attack"
const secondAlt = 'Players smiling before a match'
const heading = "Kabalega's warriors play rugby"

async function expectPhoto(page: Page, alt: string) {
  const exposed = page.locator('.opening').getByRole('img')
  await expect(exposed).toHaveCount(1)
  await expect(exposed).toHaveAttribute('aria-label', alt)
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.route('**/images/*.jpg', (route) => route.fulfill({ status: 404, body: '' }))
  await page.clock.install({ time: new Date('2026-11-18T00:00:00Z') })
})

test('plays through the photos with three hidden progress bars', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await expect(page.locator('.progress')).toHaveAttribute('aria-hidden', 'true')
  await expect(page.locator('.progress .bar')).toHaveCount(3)
  await expectPhoto(page, firstAlt)
  await page.clock.runFor(6100)
  await expectPhoto(page, secondAlt)
})

test('pause is a text-free target in the bottom-right quarter of the photo', async ({ page }) => {
  await page.goto('/')
  const pause = page.getByRole('button', { name: 'Pause', exact: true })
  await expect(pause).toBeVisible()
  expect.soft((await pause.textContent())?.trim()).toBe('')

  const openingBox = await page.locator('.opening').boundingBox()
  const pauseBox = await pause.boundingBox()
  if (!openingBox || !pauseBox) throw new Error('Missing opening or Pause bounding box')
  expect.soft(Math.abs(pauseBox.width - 40)).toBeLessThanOrEqual(1)
  expect.soft(Math.abs(pauseBox.height - 40)).toBeLessThanOrEqual(1)
  expect.soft(pauseBox.x).toBeGreaterThanOrEqual(openingBox.x + openingBox.width / 2)
  expect.soft(pauseBox.y).toBeGreaterThanOrEqual(openingBox.y + openingBox.height / 2)
  expect.soft(pauseBox.x + pauseBox.width).toBeLessThanOrEqual(openingBox.x + openingBox.width)
  expect.soft(pauseBox.y + pauseBox.height).toBeLessThanOrEqual(openingBox.y + openingBox.height)

  await pause.click()
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeVisible()
  expect.soft((await play.textContent())?.trim()).toBe('')
})

for (const interaction of ['hover', 'keyboard focus'] as const) {
  test(`pause border is quieter at rest than on ${interaction}`, async ({ page }) => {
    await page.goto('/')
    const pause = page.getByRole('button', { name: 'Pause', exact: true })
    await expect(pause).toBeVisible()
    await page.mouse.move(0, 0)
    await expect(pause).toHaveCSS('border-top-color', 'rgba(255, 255, 255, 0.5)')
    await expect.soft(pause).toHaveCSS('opacity', '1')

    if (interaction === 'hover') {
      await pause.hover()
    } else {
      await page.locator('.opening').getByRole('link', { name: 'Our story', exact: true }).focus()
      await page.keyboard.press('Tab')
      await expect(pause).toBeFocused()
    }
    await expect.soft(pause).toHaveCSS('border-top-color', 'rgb(255, 255, 255)')
    await expect.soft(pause).toHaveCSS('opacity', '1')
  })
}

test('pause icon stays opaque with at least 3:1 contrast over a white photo', async ({ page }) => {
  await page.goto('/')
  const pause = page.getByRole('button', { name: 'Pause', exact: true })
  await expect(pause).toBeVisible()
  await expect.soft(pause).toHaveCSS('opacity', '1')
  await expect.soft(pause.locator('svg')).toHaveCSS('opacity', '1')
  await expect.soft(pause.locator('path')).toHaveCSS('fill', 'rgb(255, 255, 255)')
  const background = await pause.evaluate((button) => getComputedStyle(button).backgroundColor)
  const channels = background.match(/[\d.]+/g)?.map(Number)
  if (!channels || channels.length < 3) throw new Error(`Unexpected background: ${background}`)
  const alpha = channels[3] ?? 1
  const linear = channels.slice(0, 3).map((channel) => {
    const srgb = (channel * alpha + 255 * (1 - alpha)) / 255
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
  expect(1.05 / (luminance + 0.05)).toBeGreaterThanOrEqual(3)
})

test('pause saves the flag and stops photos, zoom and the bar', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeVisible()
  await expect(play).not.toHaveAttribute('aria-pressed')
  expect(await page.evaluate(() => sessionStorage.getItem('abar-paused'))).toBe('1')
  await page.clock.runFor(20000)
  await expectPhoto(page, firstAlt)
  await expect(page.locator('.photo.active')).toHaveCSS('animation-play-state', 'paused')
  await expect(page.locator('.bar.active')).toHaveCSS('animation-play-state', 'paused')
})

test('the outgoing photo keeps its zoom through the fade', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await page.clock.runFor(6100)
  await expectPhoto(page, secondAlt)
  const outgoing = page.locator('.photo').nth(0)
  await outgoing.evaluate((photo) => {
    const fade = photo.getAnimations().find(
      (animation): animation is CSSAnimation =>
        animation instanceof CSSAnimation && animation.animationName.endsWith('-photo-fade-out'),
    )
    if (!fade) throw new Error('Missing outgoing fade animation')
    fade.currentTime = 400
    fade.pause()
  })
  const opacity = await outgoing.evaluate((photo) => Number(getComputedStyle(photo).opacity))
  expect(opacity).toBeGreaterThan(0.05)
  expect(opacity).toBeLessThan(0.95)
  await expect(outgoing).toHaveCSS('transform', 'matrix(1.08, 0, 0, 1.08, 0, 0)')
  await outgoing.evaluate((photo) => {
    const fade = photo.getAnimations().find(
      (animation): animation is CSSAnimation =>
        animation instanceof CSSAnimation && animation.animationName.endsWith('-photo-fade-out'),
    )
    if (!fade) throw new Error('Missing outgoing fade animation')
    fade.finish()
  })
  await expect(outgoing).toHaveCSS('opacity', '0')
})

test('pause freezes a cross-fade and play resumes it', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await page.clock.runFor(6100)
  await expectPhoto(page, secondAlt)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  const fades = await page.evaluate(() =>
    [...document.querySelectorAll('.photo')]
      .flatMap((photo) => photo.getAnimations())
      .filter((animation): animation is CSSAnimation =>
        animation instanceof CSSAnimation && (
          animation.animationName.endsWith('-photo-fade-out') ||
          animation.animationName.endsWith('-photo-fade-in')
        ),
      )
      .map((animation) => {
        animation.currentTime = 400
        const name = animation.animationName.endsWith('-photo-fade-out')
          ? 'photo-fade-out'
          : 'photo-fade-in'
        return { name, playState: animation.playState }
      }),
  )
  expect(fades).toEqual([
    { name: 'photo-fade-out', playState: 'paused' },
    { name: 'photo-fade-in', playState: 'paused' },
  ])
  const outgoing = page.locator('.photo').nth(0)
  const opacity = await outgoing.evaluate((photo) => Number(getComputedStyle(photo).opacity))
  expect(opacity).toBeGreaterThan(0.05)
  expect(opacity).toBeLessThan(0.95)
  await page.waitForTimeout(1000)
  const pausedOpacity = await outgoing.evaluate((photo) => Number(getComputedStyle(photo).opacity))
  expect(Math.abs(pausedOpacity - opacity)).toBeLessThan(0.01)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(outgoing).toHaveCSS('opacity', '0')
  await expect(page.locator('.photo').nth(1)).toHaveCSS('opacity', '1')
})

test('reduced motion turned on and off while open', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await page.clock.runFor(6100)
  await expectPhoto(page, secondAlt)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.getByRole('button', { name: /^(Pause|Play)$/ })).toHaveCount(0)
  await expect(page.locator('.progress')).toHaveCount(0)
  await expectPhoto(page, firstAlt)
  await expect(page.locator('.photo').nth(0)).toHaveCSS('animation-name', 'none')
  await expect(page.locator('.photo').nth(1)).toHaveCSS('animation-name', 'none')
  await expect(page.locator('.photo').nth(0)).toHaveCSS('opacity', '1')
  await page.clock.runFor(20000)
  await expectPhoto(page, firstAlt)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await expectPhoto(page, firstAlt)
  await page.clock.runFor(6100)
  await expectPhoto(page, secondAlt)
})

test('reduced motion turned off keeps a chosen pause', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.getByRole('button', { name: /^(Pause|Play)$/ })).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await expectPhoto(page, firstAlt)
  await page.clock.runFor(20000)
  await expectPhoto(page, firstAlt)
})

test('play uses only the time left before pause', async ({ page }) => {
  // Freeze before loading so hydration, clicks and assertions cannot consume slideshow time.
  await page.clock.pauseAt(new Date('2026-11-18T00:00:01Z'))
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await page.clock.runFor(2000)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await page.clock.runFor(20000)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  expect(await page.evaluate(() => sessionStorage.getItem('abar-paused'))).toBe('0')
  await page.clock.runFor(3900)
  await expectPhoto(page, firstAlt)
  await page.clock.runFor(200)
  await expectPhoto(page, secondAlt)
})

test('pause survives navigation and returns to the first photo at the start', async ({ page }) => {
  // Freeze before loading so hydration and assertions cannot consume slideshow time.
  await page.clock.pauseAt(new Date('2026-11-18T00:00:01Z'))
  await page.goto('/')
  // The control appears only after onMount has started the slideshow.
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await page.clock.runFor(6100)
  await expectPhoto(page, secondAlt)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  // The slideshow is paused, so let the clock run for page view transitions.
  await page.clock.resume()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Fixtures', exact: true }).click()
  await expect(page).toHaveURL(/\/fixtures$/)
  await page.getByRole('banner').getByRole('link', { name: 'Abarusura RFC', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await expectPhoto(page, firstAlt)
  await expect(page.locator('.bar.active')).toHaveCSS('transform', 'matrix(0, 0, 0, 1, 0, 0)')
  await page.clock.runFor(10000)
  await expectPhoto(page, firstAlt)
})

test('a new browser session plays even when the previous session paused', async ({ page, browser, baseURL }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  const context = await browser.newContext({ baseURL, reducedMotion: 'no-preference' })
  try {
    const fresh = await context.newPage()
    await fresh.route('**/images/*.jpg', (route) => route.fulfill({ status: 404, body: '' }))
    await fresh.clock.install()
    await fresh.goto('/')
    await expect(fresh.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
    await fresh.clock.runFor(6100)
    await expectPhoto(fresh, secondAlt)
  } finally {
    await context.close()
  }
})

test('reduced motion keeps only the first photo and no motion controls', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByRole('button', { name: /^(Pause|Play)$/ })).toHaveCount(0)
  await expect(page.locator('.progress')).toHaveCount(0)
  await expectPhoto(page, firstAlt)
  await expect(page.locator('.photo').first()).toHaveCSS('animation-name', 'none')
  await page.clock.runFor(20000)
  await expectPhoto(page, firstAlt)
})

test.describe('with scripts off', () => {
  test.use({ javaScriptEnabled: false })

  test('keeps the first photo still with no dead control', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('button', { name: /^(Pause|Play)$/ })).toHaveCount(0)
    await expect(page.locator('.progress')).toHaveCount(0)
    await expectPhoto(page, firstAlt)
    await expect(page.locator('.photo').first()).toHaveCSS('animation-name', 'none')
  })
})

test('missing photos leave readable text on navy and a working Pause', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
  await expect(page.locator('.opening')).toHaveCSS('background-color', 'rgb(12, 20, 50)')
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await page.clock.runFor(20000)
  await expectPhoto(page, firstAlt)
})
