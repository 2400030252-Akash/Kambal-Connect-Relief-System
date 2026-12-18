import { test, expect, type Page } from '@playwright/test'
const base = 'http://127.0.0.1:8014/api'
const click = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).first().click()
const go = (page: Page, name: string) =>
  page.locator('nav:visible').getByRole('link', { name }).click()
const kpis = (page: Page) => page.locator('.metrics.six strong')
test.beforeEach(async ({ page, request }) => {
  const r = await request.post(base + '/demo/reset', {
    headers: { 'X-Demo-Role': 'coordinator' },
    data: { confirm: true },
  })
  expect(r.status()).toBe(200)
  await page.route('**/tile.openstreetmap.org/**', (r) => r.abort())
  await page.goto('/')
  await expect(kpis(page)).toHaveText(['390', '300', '90', '8', '5', '3'], { timeout: 20000 })
})
test('Coordinator journey with live SQLite persistence', async ({ page, request }, info) => {
  const before = Date.now()
  await go(page, 'AI Request Intake')
  await click(page, 'English')
  await click(page, 'Extract request')
  await page.getByLabel('Shelter name').selectOption({ label: 'Muskaan Centre' })
  await page.getByRole('checkbox').check()
  await click(page, 'Submit request')
  await expect(kpis(page).first()).toHaveText('390')
  await expect(page.locator('tbody tr').first()).toContainText('10 children')
  await go(page, 'Smart Allocation')
  await click(page, 'Generate allocation plan')
  await expect(page.locator('.plan-totals strong').nth(1)).toHaveText('300', { timeout: 20000 })
  await expect(page.locator('.plan-totals strong').nth(2)).toHaveText('90')
  await click(page, 'Details')
  await expect(page.getByRole('dialog')).toContainText('Calculated priority')
  await expect(page.getByRole('dialog')).toContainText('straight-line')
  await page.locator('.toast').waitFor({ state: 'hidden', timeout: 10000 })
  await page.screenshot({ path: info.outputPath('explanation.png') })
  await click(page, 'Close')
  await page.screenshot({ path: info.outputPath('draft.png') })
  await click(page, 'Confirm plan')
  await page.getByRole('link', { name: 'Open deliveries' }).click()
  const metrics = async () => await (await request.get(base + '/dashboard')).json()
  expect((await metrics()).blanketReserved).toBe(300)
  await page
    .locator('tbody tr')
    .filter({ hasText: /[234] eligible/ })
    .filter({ hasText: 'Blankets' })
    .first()
    .getByRole('button', { name: 'Claim delivery' })
    .click()
  await click(page, 'Confirm claim')
  await expect(page.locator('.trip')).toHaveCount(1)
  const jobs = async () =>
    (await (await request.get(base + '/deliveries')).json()) as {
      id: string
      status: string
      volunteerId: string
      allocation: { quantity: number }
    }[]
  const first = (await jobs()).find((d) => d.status === 'Assigned')!
  await click(page, 'Simulate Volunteer Cancellation')
  await expect(page.getByText('Last replanning event · Reassigned')).toBeVisible()
  const changed = (await jobs()).find((d) => d.id === first.id)!
  expect(changed.status).toBe('Assigned')
  expect(changed.volunteerId).not.toBe(first.volunteerId)
  await page.locator('.toast').waitFor({ state: 'hidden', timeout: 10000 })
  await page.screenshot({ path: info.outputPath('replacement.png') })
  await click(page, 'Start delivery')
  await expect(page.locator('.trip')).toContainText('In Transit')
  await click(page, 'Mark delivered')
  await expect(page.locator('.trip')).toHaveCount(0)
  await go(page, 'Impact Analytics')
  await expect(page.locator('.metrics strong').nth(1)).toHaveText(
    String(45 + first.allocation.quantity),
  )
  await page.reload()
  await expect(page.locator('.metrics strong').nth(1)).toHaveText(
    String(45 + first.allocation.quantity),
  )
  expect((await metrics()).blanketReserved).toBe(300 - first.allocation.quantity)
  expect((await metrics()).demand).toBe(390 - first.allocation.quantity)
  console.log(
    'Journey ms',
    Date.now() - before,
    'Trip',
    first.allocation.quantity,
    'From',
    first.volunteerId,
    'to',
    changed.volunteerId,
  )
})
test('Connected CRUD, reset and validation', async ({ page }) => {
  await go(page, 'Shelter Network')
  await click(page, 'Add shelter')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Shelter name').fill('Test shelter')
  await dialog.getByLabel('Location').fill('Delhi')
  await dialog.getByLabel('Total residents').fill('30')
  await dialog.getByLabel('Existing blankets').fill('10')
  await dialog.getByRole('button', { name: 'Add shelter' }).click()
  await page.getByText('Test shelter', { exact: true }).click()
  await click(page, 'Edit shelter')
  await dialog.getByLabel('Existing blankets').fill('15')
  await click(page, 'Save changes')
  await expect(dialog).toHaveCount(0)
  await go(page, 'Inventory Hub')
  await click(page, 'Update stock')
  await page.getByLabel('Stock on hand').fill('130')
  await click(page, 'Save stock')
  await expect(dialog).toHaveCount(0)
  await go(page, 'Command Center')
  await expect(kpis(page)).toHaveText(['405', '310', '95', '9', '5', '3'])
  await go(page, 'Settings')
  await click(page, 'Reset demo data')
  await click(page, 'Confirm reset')
  await expect(dialog).toHaveCount(0)
  await go(page, 'Command Center')
  await expect(kpis(page)).toHaveText(['390', '300', '90', '8', '5', '3'])
})
test('Server errors never switch to local operations', async ({ page }) => {
  await page.route('**/api/state', (route) => route.abort())
  await page.reload()
  await expect(page.getByText('Operations unavailable')).toBeVisible()
  await page.unroute('**/api/state')
  await click(page, 'Try again')
  await expect(kpis(page).first()).toHaveText('390')
})
test('Mobile plan, coordinator override and delivery queue', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/allocation')
  await click(page, 'Generate allocation plan')
  await expect(page.getByRole('button', { name: 'Confirm plan' })).toBeEnabled({ timeout: 20000 })
  await expect(page.locator('.plan-totals strong').nth(1)).toHaveText('300', { timeout: 20000 })
  await page.locator('.toast').waitFor({ state: 'hidden', timeout: 10000 })
  await page.screenshot({ path: info.outputPath('phone.png') })
  await click(page, 'Details')
  await page.getByLabel('Allocation quantity').fill('1')
  await page.getByLabel('Reason for override').fill('Vehicle changed')
  await click(page, 'Save override')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Coordinator override').first()).toBeVisible()
  await click(page, 'Confirm plan')
  await page.getByRole('link', { name: 'Open deliveries' }).click()
  await expect(page.getByRole('button', { name: 'Claim delivery' }).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
async function claimBlankets(page: Page, candidates: RegExp) {
  await go(page, 'Smart Allocation')
  await click(page, 'Generate allocation plan')
  await click(page, 'Confirm plan')
  await page.getByRole('link', { name: 'Open deliveries' }).click()
  await page
    .locator('tbody tr')
    .filter({ hasText: candidates })
    .filter({ hasText: 'Blankets' })
    .first()
    .getByRole('button', { name: 'Claim delivery' })
    .click()
  await click(page, 'Confirm claim')
  await expect(page.locator('.trip')).toHaveCount(1)
}
test('Cancellation without a replacement raises an alert and protects stock', async ({
  page,
  request,
}) => {
  await claimBlankets(page, /1 eligible/)
  await click(page, 'Simulate Volunteer Cancellation')
  await expect(page.getByText('Last replanning event · Awaiting reassignment')).toBeVisible()
  await expect(page.locator('.trip')).toHaveCount(0)
  expect((await (await request.get(base + '/dashboard')).json()).blanketReserved).toBe(300)
  await go(page, 'Command Center')
  await expect(
    page.locator('.warning').filter({ hasText: 'Coordinator review needed' }),
  ).toBeVisible()
})
test('In-transit cancellation waits for a verified return before reassignment', async ({
  page,
  request,
}) => {
  await claimBlankets(page, /[234] eligible/)
  const inventory = async () => (await request.get(base + '/inventory')).json()
  const before = await inventory()
  await click(page, 'Start delivery')
  await click(page, 'Cancel for review')
  await expect(page.locator('.trip')).toContainText('Review required')
  await click(page, 'Review custody')
  await page.locator('select[name=outcome]').selectOption('returned')
  await page.locator('textarea[name=reason]').fill('Depot receipt')
  await click(page, 'Record decision')
  await expect(page.getByText('Last replanning event · Reassigned')).toBeVisible()
  await expect(page.getByText(/Return verified by coordinator/)).toBeVisible()
  expect(await inventory()).toEqual(before)
  expect((await (await request.get(base + '/dashboard')).json()).demand).toBe(390)
})
