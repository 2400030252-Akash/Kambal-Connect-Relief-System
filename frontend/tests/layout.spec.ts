import { test, expect } from '@playwright/test'
const pages = [
  '/',
  '/intake',
  '/shelters',
  '/inventory',
  '/allocation',
  '/volunteers',
  '/weather',
  '/analytics',
  '/settings',
]
for (const [width, height] of [
  [1440, 960],
  [390, 844],
  [1024, 768],
]) {
  test('Layout at ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('Failed to load resource'))
        errors.push(msg.text())
    })
    if (width !== 1440) await page.route('**/tile.openstreetmap.org/**', (r) => r.abort())
    await page.goto('/')
    for (const [i, path] of pages.entries()) {
      if (i) {
        if (width < 981) await page.getByLabel('Open navigation').click()
        const link = page.locator('nav:visible a').nth(i)
        await link.click()
      }
      await expect(page).toHaveURL('http://127.0.0.1:5175' + path)
      await expect(page.locator('h1')).toBeVisible({ timeout: 30000 })
      await page.evaluate(() => document.fonts.ready)
      if (!i) await expect(page.locator('.leaflet-marker-icon')).toHaveCount(8)
      if (path === '/analytics')
        await expect(page.locator('.recharts-pie-sector').first()).toBeVisible()
      await page.waitForTimeout(i ? 150 : 1200)
      expect
        .soft(await page.evaluate(() => document.documentElement.scrollWidth), path)
        .toBeLessThanOrEqual(width)
      await page.screenshot({ path: info.outputPath('page-' + i + '.png'), fullPage: i > 0 })
    }
    expect(errors).toEqual([])
  })
}
