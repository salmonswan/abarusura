import { expect, test } from '@playwright/test'

// The footer year is the build year in Kampala time. The build and this run share a year.
const kampalaYear = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kampala', year: 'numeric' }).format(new Date())

test('an unknown address shows the site page not found with a 404 status', async ({ page }) => {
  const response = await page.goto('/no-such-page')
  expect(response?.status()).toBe(404)
  await expect(page).toHaveTitle('Page not found · Abarusura RFC')

  const header = page.getByRole('banner')
  await expect(header).toHaveCount(1)
  await expect(header.getByRole('link', { name: 'Abarusura RFC', exact: true })).toHaveAttribute('href', '/')
  await expect(header.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect(header.getByRole('link', { name: 'Join the club', exact: true })).toHaveAttribute('href', '/story')
  await expect(page.getByRole('contentinfo')).toHaveText(`© ${kampalaYear} Abarusura Rugby Football Club · A member of Uganda Rugby Union · Hoima`)

  const main = page.getByRole('main')
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found')
  await expect(main.getByText('The address may be mistyped, or the page has moved.', { exact: true })).toBeVisible()
  const home = main.getByRole('link', { name: 'Back to the home page', exact: true })
  await expect(home).toHaveAttribute('href', '/')
})

test('the link on the page not found leads home', async ({ page }) => {
  await page.goto('/no-such-page')
  await page.getByRole('main').getByRole('link', { name: 'Back to the home page', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(new URL(page.url()).pathname).toBe('/')
  await expect(page).toHaveTitle('Abarusura RFC')
})

for (const width of [320, 768, 1280]) {
  test(`the page not found has no sideways scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/no-such-page')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}
