import { expect, test, type Page } from '@playwright/test'
import { pageMeta, pageUrl } from '../src/lib/page-meta'

async function expectHead(page: Page, path: string, title: string, description: string) {
  await expect(page).toHaveTitle(title)
  await expect(page.locator('head title')).toHaveCount(1)

  const expected: [string, string][] = [
    ['meta[name="description"]', description],
    ['meta[property="og:title"]', title],
    ['meta[property="og:description"]', description],
    ['meta[property="og:type"]', 'website'],
    ['meta[property="og:url"]', pageUrl(path)],
  ]
  for (const [selector, content] of expected) {
    const tag = page.locator(`head ${selector}`)
    await expect(tag, selector).toHaveCount(1)
    await expect(tag, selector).toHaveAttribute('content', content)
  }
}

for (const [path, meta] of Object.entries(pageMeta)) {
  test(`${path} describes itself for search results and link previews`, async ({ page }) => {
    await page.goto(path)
    await expectHead(page, path, meta.title, meta.description)
  })
}

test('the page not found describes itself for search results and link previews', async ({ page }) => {
  const response = await page.goto('/no-such-page')
  expect(response?.status()).toBe(404)
  await expectHead(
    page,
    '/no-such-page',
    'Page not found · Abarusura RFC',
    'This page of the Abarusura RFC site could not be found.',
  )
})

test('the description follows the page after moving within the site', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Our story', exact: true }).click()
  await expect(page).toHaveURL(/\/story$/)
  await expectHead(page, '/story', pageMeta['/story'].title, pageMeta['/story'].description)
})
