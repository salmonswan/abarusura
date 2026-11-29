/// <reference lib="es2024.promise" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { fixture, stubFixtures } from './support/fixtures-stub'

const now = new Date('2026-12-03T10:00:00Z')
const rows = [
  fixture({ venue: 'Sir Tito Winyi Stadium, Kiryatete' }),
  fixture({ id: 2, team: 'women', kickoff: '2026-11-15T11:00:00Z', opponent: 'Masindi', home_away: 'away', score_for: 24, score_against: 12 }),
  fixture({ id: 3, kickoff: '2026-11-08T11:00:00Z', opponent: 'Kasese', home_away: 'away', score_for: 17, score_against: 19 }),
]
const strip = (page: Page) => page.getByRole('region', { name: 'Matchday', exact: true })
const seconds = (page: Page) => strip(page).locator('.count div').filter({ hasText: 'SEC' }).locator('b')
const minutes = (page: Page) => strip(page).locator('.count div').filter({ hasText: 'MIN' }).locator('b')

function luminance(rgb: number[]) {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

async function open(page: Page) {
  await page.goto('/')
}

test.beforeEach(async ({ page, javaScriptEnabled }) => {
  await page.route('**/images/*.jpg', (route) => route.fulfill({ status: 404, body: '' }))
  if (javaScriptEnabled !== false) {
    await page.clock.install({ time: now })
    await page.clock.pauseAt(now)
  }
})

test('shows the next fixture with Hoima kickoff and a quiet countdown', async ({ page }) => {
  await stubFixtures(page, rows)
  await open(page)
  const matchday = strip(page)
  await expect(matchday.getByText('NEXT FIXTURE · MEN', { exact: true })).toBeVisible()
  await expect(matchday.getByText('Abarusura v Fort Portal', { exact: true })).toBeVisible()
  await expect(matchday.locator('time')).toHaveText('Sun 6 Dec, 14:00')
  await expect(matchday.locator('time')).toHaveAttribute('datetime', '2026-12-06T11:00:00Z')
  await expect(matchday.getByText('Sir Tito Winyi Stadium, Kiryatete')).toBeVisible()
  await expect(matchday.locator('.count')).toHaveAttribute('aria-live', 'off')
  await expect(matchday.locator('.count b')).toHaveText(['3', '1', '0', '00'])
  await expect(matchday.locator('.panels')).not.toHaveAttribute('aria-busy', 'true')
  await expect(matchday.locator('[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"]')).toBeEmpty()
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`counts each second with reduced motion ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await stubFixtures(page, rows)
    await open(page)
    await expect(strip(page).getByRole('button', { name: 'Pause countdown', exact: true })).toBeVisible()
    await expect(seconds(page)).toHaveText('00')
    await page.clock.runFor(1000)
    await expect(seconds(page)).toHaveText('59')
    await expect(minutes(page)).toHaveText('59')
  })
}

test('links the last results with Abarusura scores first', async ({ page }) => {
  await stubFixtures(page, rows)
  await open(page)
  const women = strip(page).getByRole('link').filter({ hasText: 'LAST RESULT · WOMEN' })
  await expect(women).toHaveAttribute('href', '/fixtures')
  await expect(women.locator('.score')).toHaveText('24 - 12')
  await expect(women.getByText('v Masindi, won', { exact: true })).toBeVisible()
  const men = strip(page).getByRole('link').filter({ hasText: 'LAST RESULT · MEN' })
  await expect(men).toHaveAttribute('href', '/fixtures')
  await expect(men.locator('.score')).toHaveText('17 - 19')
  await expect(men.getByText('v Kasese, lost', { exact: true })).toBeVisible()
})

test('keeps result link keyboard focus visible inside each white panel', async ({ page }) => {
  await stubFixtures(page, rows)
  await open(page)
  const pause = strip(page).getByRole('button', { name: 'Pause countdown', exact: true })
  await expect(pause).toBeVisible()
  await pause.focus()
  await expect(strip(page).getByRole('link')).toHaveCount(2)
  for (const result of await strip(page).getByRole('link').all()) {
    await page.keyboard.press('Tab')
    await expect(result).toBeFocused()
    const outline = await result.evaluate((element) => {
      const style = getComputedStyle(element)
      return {
        color: style.outlineColor,
        rgb: style.outlineColor.match(/[\d.]+/g)!.map(Number),
        width: parseFloat(style.outlineWidth),
        offset: parseFloat(style.outlineOffset),
      }
    })
    expect(outline.color).not.toBe('rgb(255, 255, 255)')
    expect(outline.width).toBeGreaterThan(0)
    expect(outline.offset).toBeLessThanOrEqual(-outline.width)
    expect(1.05 / (luminance(outline.rgb) + 0.05)).toBeGreaterThanOrEqual(3)
  }
})

test('shows an academy event when it is the soonest fixture', async ({ page }) => {
  await stubFixtures(page, [...rows, fixture({ id: 4, kickoff: '2026-12-05T10:00:00Z', team: 'academy', title: 'Hoima Schools 7s', opponent: null })])
  await open(page)
  await expect(strip(page).getByText('NEXT FIXTURE · ACADEMY')).toBeVisible()
  await expect(strip(page).getByText('Hoima Schools 7s')).toBeVisible()
  await expect(strip(page).getByText('Abarusura v Fort Portal')).toHaveCount(0)
})

test('keeps empty panels honest and unlinked', async ({ page }) => {
  await stubFixtures(page, [])
  await open(page)
  await expect(strip(page).getByText('No fixture set yet', { exact: true })).toHaveCount(1)
  await expect(strip(page).getByText('No result yet', { exact: true })).toHaveCount(2)
  await expect(page.getByText('No fixtures yet', { exact: true })).toHaveCount(0)
  await expect(strip(page).getByRole('link')).toHaveCount(0)
  await expect(strip(page).getByRole('button', { name: /countdown/ })).toHaveCount(0)
})

test('retries a failed request and shows fixtures', async ({ page }) => {
  await stubFixtures(page, ['error', rows])
  await open(page)
  await expect(strip(page).getByText('The fixtures could not load.')).toBeVisible()
  await expect(strip(page).getByRole('button', { name: /countdown/ })).toHaveCount(0)
  await strip(page).getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(strip(page).getByText('Abarusura v Fort Portal')).toBeVisible()
  await expect(strip(page).getByRole('button', { name: 'Retry' })).toHaveCount(0)
})

for (const answer of ['data', 'error'] as const) {
  test(`keeps keyboard Retry focus in matchday through loading and ${answer}`, async ({ page }) => {
    const { promise: gate, resolve: release } = Promise.withResolvers<void>()
    await stubFixtures(page, ['error', answer === 'data' ? { rows, gate } : 'error'])
    await open(page)
    const region = strip(page)
    const retry = region.getByRole('button', { name: 'Retry', exact: true })
    await expect(retry).toBeVisible()
    await retry.focus()
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        if (document.activeElement === document.body) document.body.dataset.retryFocusLost = 'true'
      })
      observer.observe(document.body, { childList: true, subtree: true })
    })
    try {
      await page.keyboard.press('Enter')
      if (answer === 'data') {
        await expect(region.getByText('Loading fixtures')).toBeVisible()
        await expect.poll(() => region.evaluate((el) => el.contains(document.activeElement))).toBe(true)
        release()
        await expect(region.getByText('Abarusura v Fort Portal')).toBeVisible()
      } else {
        await expect(retry).toBeVisible()
      }
      await expect.poll(() => region.evaluate((el) => el.contains(document.activeElement))).toBe(true)
      await expect(page.locator('body')).not.toHaveAttribute('data-retry-focus-lost', 'true')
      const indicator = await page.locator(':focus').evaluate((el) => {
        const style = getComputedStyle(el)
        return { color: style.outlineColor, width: style.outlineWidth, shadow: style.boxShadow }
      })
      expect(indicator.color).toBe('rgb(255, 255, 255)')
      expect(indicator.width).toBe('3px')
      expect(indicator.shadow).toContain('rgb(12, 20, 50)')
      await page.keyboard.press('Tab')
      await expect(region.getByRole('button', { name: answer === 'data' ? 'Pause countdown' : 'Retry', exact: true })).toBeFocused()
      await page.clock.resume()
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([])
    } finally {
      release()
    }
  })
}

test('first load and kickoff refetch do not steal keyboard focus', async ({ page }) => {
  const { promise: gate, resolve: release } = Promise.withResolvers<void>()
  const imminent = fixture({ kickoff: '2026-12-03T10:00:02Z', opponent: 'Mbarara' })
  await stubFixtures(page, [{ rows: [imminent, ...rows], gate }, rows])
  try {
    await open(page)
    await expect(strip(page).getByText('Loading fixtures')).toBeVisible()
    await page.keyboard.press('Tab')
    const target = await page.locator(':focus').elementHandle()
    expect(target).not.toBeNull()
    release()
    await expect(strip(page).getByText('Abarusura v Mbarara')).toBeVisible()
    expect(await target!.evaluate((el) => el === document.activeElement)).toBe(true)
    await page.clock.runFor(2000)
    await expect(strip(page).getByText('Abarusura v Fort Portal')).toBeVisible()
    expect(await target!.evaluate((el) => el === document.activeElement)).toBe(true)
    await expect(strip(page).locator('[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"]')).toBeEmpty()
  } finally {
    release()
  }
})

test('treats no answer after ten seconds as an error', async ({ page }) => {
  const { promise: gate, resolve: release } = Promise.withResolvers<void>()
  const requests = await stubFixtures(page, { rows, gate })
  try {
    await open(page)
    await expect.poll(() => requests.count).toBe(1)
    await expect(strip(page).getByText('Loading fixtures')).toBeVisible()
    await expect(strip(page).locator('.panels')).toHaveAttribute('aria-busy', 'true')
    await expect(strip(page).getByRole('button', { name: /countdown/ })).toHaveCount(0)
    await page.clock.runFor(9999)
    await expect(strip(page).getByText('Loading fixtures')).toBeVisible()
    await page.clock.runFor(1)
    await expect(strip(page).getByText('The fixtures could not load.')).toBeVisible()
    await expect(strip(page).locator('.panels')).not.toHaveAttribute('aria-busy', 'true')
  } finally {
    release()
  }
})

test('shows loading until the delayed answer arrives', async ({ page }) => {
  const { promise: gate, resolve: release } = Promise.withResolvers<void>()
  await stubFixtures(page, { rows, gate })
  try {
    await open(page)
    await expect(strip(page).getByText('Loading fixtures')).toBeVisible()
    await expect(strip(page).locator('.panels')).toHaveAttribute('aria-busy', 'true')
  } finally {
    release()
  }
  await expect(strip(page).getByText('Abarusura v Fort Portal')).toBeVisible()
})

test('fetches once at kickoff and replaces the next fixture', async ({ page }) => {
  const imminent = fixture({ kickoff: '2026-12-03T10:00:02Z', opponent: 'Mbarara' })
  const requests = await stubFixtures(page, [[imminent, ...rows], rows])
  await open(page)
  await expect(strip(page).getByText('Abarusura v Mbarara')).toBeVisible()
  await page.clock.runFor(2000)
  await expect.poll(() => requests.count).toBe(2)
  await expect(strip(page).getByText('Abarusura v Fort Portal')).toBeVisible()
  await page.clock.runFor(1000)
  expect(requests.count).toBe(2)
})

test('pauses and plays the countdown without hiding kickoff', async ({ page }) => {
  await stubFixtures(page, rows)
  await open(page)
  const next = strip(page).locator('.next')
  const pause = next.getByRole('button', { name: 'Pause countdown', exact: true })
  await expect(pause).toBeVisible()
  await expect(pause).not.toHaveAttribute('aria-pressed')
  const panelBox = await next.boundingBox()
  const controlBox = await pause.boundingBox()
  expect(controlBox!.width).toBe(40)
  expect(controlBox!.height).toBe(40)
  expect(controlBox!.x).toBeGreaterThanOrEqual(panelBox!.x)
  expect(controlBox!.y).toBeGreaterThanOrEqual(panelBox!.y)
  expect(controlBox!.x + controlBox!.width).toBeLessThanOrEqual(panelBox!.x + panelBox!.width)
  expect(controlBox!.y + controlBox!.height).toBeLessThanOrEqual(panelBox!.y + panelBox!.height)
  await pause.click()
  await expect(next.getByRole('button', { name: 'Play countdown', exact: true })).toBeVisible()
  const frozen = await seconds(page).textContent()
  await page.clock.runFor(5000)
  await expect(seconds(page)).toHaveText(frozen!)
  await expect(next.locator('time')).toHaveText('Sun 6 Dec, 14:00')
  await next.getByRole('button', { name: 'Play countdown', exact: true }).click()
  await expect(pause).toBeVisible()
  await page.clock.runFor(1000)
  await expect(seconds(page)).toHaveText('54')
})

test('keeps both countdown icons at least 3 to 1 against the composited button', async ({ page }) => {
  await stubFixtures(page, rows)
  await open(page)
  for (const name of ['Pause countdown', 'Play countdown']) {
    const control = strip(page).getByRole('button', { name, exact: true })
    await expect(control).toBeVisible()
    const colors = await control.evaluate((button) => {
      const style = getComputedStyle(button)
      const background = style.backgroundColor.match(/[\d.]+/g)!.map(Number)
      const panel = getComputedStyle(button.closest('.next')!).backgroundColor.match(/[\d.]+/g)!.map(Number)
      const alpha = background[3] ?? 1
      return {
        icon: getComputedStyle(button.querySelector('path')!).fill,
        background: background.slice(0, 3).map((channel, index) => channel * alpha + panel[index] * (1 - alpha)),
      }
    })
    expect(colors.icon).toBe('rgb(255, 255, 255)')
    expect(1.05 / (luminance(colors.background) + 0.05)).toBeGreaterThanOrEqual(3)
    if (name === 'Pause countdown') await control.click()
  }
})

test('stores countdown pause and play only in the visit storage key', async ({ page }) => {
  await stubFixtures(page, rows)
  await open(page)
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  await strip(page).getByRole('button', { name: 'Pause countdown', exact: true }).click()
  expect(await page.evaluate(() => sessionStorage.getItem('abar-countdown-paused'))).toBe('true')
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  await strip(page).getByRole('button', { name: 'Play countdown', exact: true }).click()
  expect(await page.evaluate(() => sessionStorage.getItem('abar-countdown-paused'))).toBe('false')
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
})

test('fits the data state at 320px without covering the tag or count numbers', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await stubFixtures(page, rows)
  await open(page)
  const control = strip(page).getByRole('button', { name: 'Pause countdown', exact: true })
  await expect(control).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  const controlBox = await control.boundingBox()
  expect(controlBox).not.toBeNull()
  const textBoxes = await strip(page).locator('.next').evaluate((panel) => {
    const tagText = document.createRange()
    tagText.selectNodeContents(panel.querySelector('.next-tag')!)
    return [...tagText.getClientRects(), ...Array.from(panel.querySelectorAll('.count b'), (number) => number.getBoundingClientRect())]
      .map(({ x, y, width, height }) => ({ x, y, width, height }))
  })
  expect(textBoxes.length).toBeGreaterThanOrEqual(5)
  for (const text of textBoxes) {
    const overlaps = controlBox!.x < text.x + text.width && controlBox!.x + controlBox!.width > text.x
      && controlBox!.y < text.y + text.height && controlBox!.y + controlBox!.height > text.y
    expect(overlaps).toBe(false)
  }
})

test('keeps a paused countdown across reloads in the same visit', async ({ page }) => {
  await stubFixtures(page, rows)
  await open(page)
  await strip(page).getByRole('button', { name: 'Pause countdown' }).click()
  await page.clock.resume()
  await page.reload()
  await expect(strip(page).getByRole('button', { name: 'Play countdown' })).toBeVisible()
  const frozen = await seconds(page).textContent()
  await page.clock.runFor(5000)
  await expect(seconds(page)).toHaveText(frozen!)
})

test('waits to refetch a passed kickoff until countdown play', async ({ page }) => {
  const imminent = fixture({ kickoff: '2026-12-03T10:00:02Z', opponent: 'Mbarara' })
  const requests = await stubFixtures(page, [[imminent, ...rows], rows])
  await open(page)
  await strip(page).getByRole('button', { name: 'Pause countdown' }).click()
  await page.clock.runFor(5000)
  expect(requests.count).toBe(1)
  await expect(strip(page).getByText('Abarusura v Mbarara')).toBeVisible()
  await strip(page).getByRole('button', { name: 'Play countdown' }).click()
  await expect(strip(page).getByText('Abarusura v Fort Portal')).toBeVisible()
  expect(requests.count).toBe(2)
})

test('keeps countdown controls working when storage fails', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new Error('Storage unavailable') }
    Storage.prototype.setItem = () => { throw new Error('Storage unavailable') }
  })
  await stubFixtures(page, rows)
  await open(page)
  await strip(page).getByRole('button', { name: 'Pause countdown' }).click()
  await expect(strip(page).getByRole('button', { name: 'Play countdown' })).toBeVisible()
  await strip(page).getByRole('button', { name: 'Play countdown' }).click()
  await page.clock.runFor(1000)
  await expect(seconds(page)).toHaveText('59')
})

test.describe('with scripts off', () => {
  test.use({ javaScriptEnabled: false })
  test('prerenders loading and explains how to see fixtures', async ({ page }) => {
    const requests = await stubFixtures(page, rows)
    await page.goto('/')
    await expect(strip(page).locator('noscript p')).toBeVisible()
    await expect(strip(page).locator('noscript p')).toHaveText('Turn on JavaScript to see fixtures.')
    await expect(strip(page).getByText('Loading fixtures')).toBeVisible()
    await expect(strip(page).locator('.panels')).toHaveAttribute('aria-busy', 'true')
    await expect(strip(page).getByRole('button', { name: /countdown/ })).toHaveCount(0)
    expect(requests.count).toBe(0)
  })
})

for (const state of ['data', 'empty', 'error'] as const) {
  test(`matchday ${state} state meets WCAG AA`, async ({ page }) => {
    await stubFixtures(page, state === 'data' ? rows : state === 'empty' ? [] : 'error')
    await open(page)
    await expect(strip(page).getByText(state === 'data' ? 'Abarusura v Fort Portal' : state === 'empty' ? 'No fixture set yet' : 'The fixtures could not load.', { exact: true })).toBeVisible()
    await page.clock.resume()
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    expect(violations).toEqual([])
  })
}

test('announces each failed retry once from a persistent status and marks the focused region busy', async ({ page }) => {
  const { promise: gate, resolve: release } = Promise.withResolvers<void>()
  await stubFixtures(page, 'error')
  await open(page)
  const region = strip(page)
  await expect(region).toHaveAttribute('tabindex', '-1')
  await expect(region.getByRole('button', { name: 'Retry', exact: true })).toBeVisible()
  const live = region.locator('[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"]')
  await expect(live).toHaveCount(1)
  const status = await live.elementHandle()
  await live.evaluate((el) => {
    el.setAttribute('data-announcements', '0')
    new MutationObserver(() => {
      if (el.textContent?.trim()) el.setAttribute('data-announcements', String(Number(el.getAttribute('data-announcements')) + 1))
    }).observe(el, { childList: true, characterData: true, subtree: true })
  })
  await page.route('**/items/fixtures**', async (route) => {
    await gate
    await route.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ errors: [{ message: 'Unavailable' }] }) })
  })
  try {
    await region.getByRole('button', { name: 'Retry', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(region).toBeFocused()
    await expect(region).toHaveAttribute('aria-busy', 'true')
    await expect(live).toBeEmpty()
    expect(await status!.evaluate((el) => el.isConnected)).toBe(true)
    release()
    await expect(live).toHaveText('The fixtures could not load.')
    await expect(live).toHaveCount(1)
    await expect(live).toHaveAttribute('data-announcements', '1')
    await expect(region).not.toHaveAttribute('aria-busy', 'true')
    await expect(region).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(region.getByRole('button', { name: 'Retry', exact: true })).toBeFocused()
    await region.focus()
    await expect(live).toHaveAttribute('data-announcements', '1')
    await stubFixtures(page, rows)
    await region.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(region.getByText('Abarusura v Fort Portal')).toBeVisible()
    await expect(region).not.toHaveAttribute('aria-busy', 'true')
    await expect(live).toBeEmpty()
    expect(await status!.evaluate((el) => el.isConnected)).toBe(true)
    await expect(live).toHaveAttribute('data-announcements', '1')
  } finally {
    release()
  }
})
