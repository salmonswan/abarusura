import { expect, test } from '@playwright/test'

for (const [width, gutter] of [[320, 16], [768, 24], [1280, 40]] as const) {
  test(`shares ${gutter}px page gutters at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/gallery')

    for (const section of [page.locator('.page-header'), page.getByRole('region', { name: 'Albums' }), page.locator('footer')]) {
      await expect(section).toHaveCSS('padding-left', `${gutter}px`)
      await expect(section).toHaveCSS('padding-right', `${gutter}px`)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)

    if (width >= 960) {
      await page.keyboard.press('Tab')
      const gap = await page.evaluate(() => {
        const focus = document.activeElement!
        const header = document.querySelector('header')!
        const ring = getComputedStyle(focus)
        return focus.getBoundingClientRect().top - header.getBoundingClientRect().bottom
          - parseFloat(ring.outlineWidth) - parseFloat(ring.outlineOffset)
      })
      expect(gap).toBeGreaterThanOrEqual(0)
    }
  })
}
