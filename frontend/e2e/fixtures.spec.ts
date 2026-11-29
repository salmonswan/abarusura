/// <reference lib="es2024.promise" />
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { fixture, stubFixtures } from './support/fixtures-stub'

const now = new Date('2026-11-29T09:00:00Z')
const rows = [
  fixture({ id: 1 }),
  fixture({ id: 2, kickoff: '2026-12-13T08:00:00Z', team: 'academy', opponent: null, title: 'Hoima Schools 7s' }),
  fixture({ id: 3, kickoff: '2026-12-20T12:00:00Z', team: 'women', opponent: 'Mbarara' }),
  fixture({ id: 4, kickoff: '2026-11-15T12:00:00Z', team: 'women', opponent: 'Masindi', home_away: 'away', score_for: 24, score_against: 12 }),
  fixture({ id: 5, kickoff: '2026-11-08T12:00:00Z', opponent: 'Kasese', home_away: 'away', score_for: 17, score_against: 19 }),
  fixture({ id: 6, kickoff: '2026-11-01T07:00:00Z', team: 'academy', opponent: null, title: 'Bunyoro Schools Festival' }),
  fixture({ id: 7, kickoff: '2026-11-22T12:00:00Z', opponent: 'Hoima City', score_for: 12, score_against: 12 }),
]
const panel = (page: Page) => page.getByRole('tabpanel')
const list = (page: Page) => panel(page).getByRole('listitem')
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })

async function axe(page: Page) {
  await page.clock.resume()
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([])
}

test.beforeEach(async ({ page, javaScriptEnabled }) => {
  if (javaScriptEnabled) {
    await page.clock.install({ time: now })
    await page.clock.pauseAt(now)
  }
})

test('preserves compact fixture tab typography', async ({ page }) => {
  await stubFixtures(page, rows)
  await page.goto('/fixtures')
  for (const name of ['All', 'Men', 'Women', 'Academy']) {
    await expect(tab(page, name)).toHaveCSS('font-size', '14px')
  }
})

test('orders months and rows with Hoima dates and home side first', async ({ page }) => {
  await stubFixtures(page, rows)
  await page.goto('/fixtures')
  await expect(panel(page).getByRole('heading', { level: 2 })).toHaveText(['DECEMBER 2026', 'NOVEMBER 2026'])
  await expect(list(page)).toHaveCount(7)
  const matchLines = ['Abarusura v Fort Portal', 'Hoima Schools 7s', 'Abarusura v Mbarara', 'Abarusura 12 - 12 Hoima City', 'Masindi 12 - 24 Abarusura', 'Kasese 19 - 17 Abarusura', 'Bunyoro Schools Festival']
  for (const [index, line] of matchLines.entries()) await expect(list(page).nth(index)).toContainText(line)
  await expect(list(page).first()).toContainText('Sun 6 Dec')
  await expect(list(page).first()).toContainText('14:00')
  await expect(list(page).first()).toContainText('Men · Home')
  await expect(list(page).first().locator('time')).toHaveAttribute('datetime', '2026-12-06T11:00:00Z')
  await expect(list(page).nth(5)).toContainText('Men · Away')
  await axe(page)
})

test('gives each fixture its data derived pill', async ({ page }) => {
  await stubFixtures(page, rows)
  await page.goto('/fixtures')
  await expect(list(page)).toHaveCount(7)
  for (const [index, pill] of ['Upcoming', 'Upcoming', 'Upcoming', 'Drawn', 'Won', 'Lost', 'Played'].entries()) {
    await expect(list(page).nth(index).getByText(pill, { exact: true })).toBeVisible()
  }
})

test('filters every team and labels the panel with its selected tab', async ({ page }) => {
  await stubFixtures(page, rows)
  await page.goto('/fixtures')
  for (const [name, count, label] of [['Men', 3, 'Men ·'], ['Women', 2, 'Women ·'], ['Academy', 2, 'Academy ·'], ['All', 7, '']] as const) {
    await tab(page, name).click()
    await expect(panel(page)).toHaveAccessibleName(name)
    await expect(list(page)).toHaveCount(count)
    for (const row of await list(page).all()) await expect(row).toContainText(label)
    const selected = tab(page, name)
    await expect(selected).toHaveAttribute('aria-selected', 'true')
    await expect(selected).toHaveAttribute('aria-controls', await panel(page).getAttribute('id') as string)
    await expect(panel(page)).toHaveAttribute('aria-labelledby', await selected.getAttribute('id') as string)
  }
})

test('uses one tab stop with immediate arrow Home and End selection', async ({ page }) => {
  await stubFixtures(page, rows)
  await page.goto('/fixtures')
  await tab(page, 'All').focus()
  await page.keyboard.press('Tab')
  await expect(panel(page)).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(tab(page, 'All')).toBeFocused()
  for (const [key, name] of [['ArrowRight', 'Men'], ['Home', 'All'], ['ArrowLeft', 'Academy'], ['ArrowRight', 'All'], ['End', 'Academy'], ['Home', 'All']]) {
    await page.keyboard.press(key)
    await expect(tab(page, name)).toBeFocused()
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true')
    await expect(panel(page)).toHaveAccessibleName(name)
    expect(await page.getByRole('tab').evaluateAll((tabs) => tabs.filter((t) => t.getAttribute('tabindex') === '0').length)).toBe(1)
  }
})

test('shows a specific empty team message', async ({ page }) => {
  await stubFixtures(page, rows.filter((row) => row.team !== 'women'))
  await page.goto('/fixtures')
  await tab(page, 'Women').click()
  await expect(panel(page).getByText("No women's fixtures yet", { exact: true })).toBeVisible()
  await expect(list(page)).toHaveCount(0)
  await axe(page)
})

test('shows the whole list empty state even after selecting a team', async ({ page }) => {
  await stubFixtures(page, [])
  await page.goto('/fixtures')
  await expect(panel(page).getByText('No fixtures yet', { exact: true })).toBeVisible()
  await tab(page, 'Women').click()
  await expect(panel(page).getByText('No fixtures yet', { exact: true })).toBeVisible()
  await axe(page)
})

test('shows an error and Retry loads fixtures on the same tab', async ({ page }) => {
  await stubFixtures(page, ['error', rows])
  await page.goto('/fixtures')
  await expect(panel(page).getByText('The fixtures could not load.')).toBeVisible()
  await axe(page)
  await tab(page, 'Women').click()
  await panel(page).getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(list(page)).toHaveCount(2)
  await expect(panel(page)).toHaveAccessibleName('Women')
  await expect(panel(page).getByText('Abarusura v Mbarara')).toBeVisible()
})

for (const answer of ['data', 'error'] as const) {
  test(`keeps keyboard Retry focus in fixtures through loading and ${answer}`, async ({ page }) => {
    const { promise: gate, resolve: release } = Promise.withResolvers<void>()
    await stubFixtures(page, ['error', answer === 'data' ? { rows, gate } : 'error'])
    await page.goto('/fixtures')
    const retry = panel(page).getByRole('button', { name: 'Retry', exact: true })
    await expect(retry).toBeVisible()
    await retry.focus()
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        if (document.activeElement === document.body) document.body.dataset.retryFocusLost = 'true'
      })
      observer.observe(document.body, { childList: true, subtree: true })
    })
    const focusIsInside = () => panel(page).evaluate((el) => {
      const region = el.closest('section') ?? el
      return document.activeElement !== document.body && region.contains(document.activeElement)
    })
    try {
      await page.keyboard.press('Enter')
      if (answer === 'data') {
        await expect(panel(page).getByText('Loading fixtures')).toBeVisible()
        await expect.poll(focusIsInside).toBe(true)
        release()
        await expect(list(page)).toHaveCount(7)
      } else {
        await expect(retry).toBeVisible()
      }
      await expect.poll(focusIsInside).toBe(true)
      await expect(page.locator('body')).not.toHaveAttribute('data-retry-focus-lost', 'true')
      const indicator = await page.locator(':focus').evaluate((el) => {
        const style = getComputedStyle(el)
        return { color: style.outlineColor, width: style.outlineWidth, shadow: style.boxShadow }
      })
      expect(indicator.color).toBe('rgb(255, 255, 255)')
      expect(indicator.width).toBe('3px')
      expect(indicator.shadow).toContain('rgb(12, 20, 50)')
      await page.keyboard.press('Tab')
      await expect(tab(page, 'All')).toBeFocused()
      await expect.poll(focusIsInside).toBe(true)
      await axe(page)
    } finally {
      release()
    }
  })
}

test('first fixtures load does not steal keyboard focus', async ({ page }) => {
  const { promise: gate, resolve: release } = Promise.withResolvers<void>()
  await stubFixtures(page, { rows, gate })
  try {
    await page.goto('/fixtures')
    await expect(panel(page).getByText('Loading fixtures')).toBeVisible()
    await tab(page, 'Women').focus()
    release()
    await expect(list(page)).toHaveCount(7)
    await expect(tab(page, 'Women')).toBeFocused()
  } finally {
    release()
  }
})

test('times out precisely after ten seconds without an answer', async ({ page }) => {
  const { promise: gate, resolve } = Promise.withResolvers<void>()
  const requests = await stubFixtures(page, { rows, gate })
  try {
    await page.goto('/fixtures')
    await expect.poll(() => requests.count).toBe(1)
    await expect(panel(page)).toHaveAttribute('aria-busy', 'true')
    await page.clock.runFor(9999)
    await expect(panel(page).getByText('Loading fixtures')).toBeVisible()
    await page.clock.runFor(1)
    await expect(panel(page).getByText('The fixtures could not load.')).toBeVisible()
    await expect(panel(page)).not.toHaveAttribute('aria-busy', 'true')
  } finally { resolve() }
})

test('keeps loading until a delayed answer arrives', async ({ page }) => {
  const { promise: gate, resolve } = Promise.withResolvers<void>()
  await stubFixtures(page, { rows, gate })
  try {
    await page.goto('/fixtures')
    await expect(panel(page).getByText('Loading fixtures')).toBeVisible()
    await expect(panel(page)).toHaveAttribute('aria-busy', 'true')
    await axe(page)
  } finally { resolve() }
  await expect(list(page)).toHaveCount(7)
  await expect(panel(page)).not.toHaveAttribute('aria-busy', 'true')
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`reflows at 320px with visible keyboard focus and ${reducedMotion} motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await page.setViewportSize({ width: 320, height: 720 })
    await stubFixtures(page, rows)
    await page.goto('/fixtures')
    await expect(list(page)).toHaveCount(7)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await tab(page, 'All').focus()
    await page.keyboard.press('ArrowRight')
    await expect(tab(page, 'Men')).toBeFocused()
    const outline = await tab(page, 'Men').evaluate((el) => ({ color: getComputedStyle(el).outlineColor, width: getComputedStyle(el).outlineWidth }))
    expect(outline.width).toBe('3px')
    expect(outline.color).toBe('rgb(12, 20, 50)')
    await axe(page)
  })
}

test.describe('with scripts off', () => {
  test.use({ javaScriptEnabled: false })
  test('prerenders loading and the JavaScript explanation', async ({ page }) => {
    const requests = await stubFixtures(page, rows)
    await page.goto('/fixtures')
    await expect(panel(page).getByText('Loading fixtures')).toBeVisible()
    await expect(panel(page)).toHaveAttribute('aria-busy', 'true')
    await expect(panel(page).locator('noscript p')).toHaveText('Turn on JavaScript to see fixtures.')
    await expect(panel(page).locator('noscript p')).toBeVisible()
    expect(requests.count).toBe(0)
  })
})

test('announces each failed retry once from a persistent status and marks the focused region busy', async ({ page }) => {
  const { promise: gate, resolve: release } = Promise.withResolvers<void>()
  await stubFixtures(page, 'error')
  await page.goto('/fixtures')
  const region = page.getByRole('region', { name: 'Fixtures', exact: true })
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
    await expect(tab(page, 'All')).toBeFocused()
    await region.focus()
    await expect(live).toHaveAttribute('data-announcements', '1')
    await stubFixtures(page, rows)
    await region.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(list(page)).toHaveCount(7)
    await expect(region).not.toHaveAttribute('aria-busy', 'true')
    await expect(live).toBeEmpty()
    expect(await status!.evaluate((el) => el.isConnected)).toBe(true)
    await expect(live).toHaveAttribute('data-announcements', '1')
  } finally {
    release()
  }
})
