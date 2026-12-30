import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { openAdminSection, seedAdminFixtures } from './support/ic-012-admin-flow.mts'
import { loginAs } from './support/sh-004-models-web-flow.mts'
import { startModelWebServices } from './support/sh-004-models-web-services.mts'
import { recordRequests, sectionLoads, type RequestRecord } from './ui-admin-state-support.mts'

const dir = resolve(root, '.cache/admin-structure-1229', process.env.ADMIN_SHOTS ?? 'after')
const phone = { width: 390, height: 844 }
test.use({ reducedMotion: 'reduce' })

async function matrix(page: Page, name: string) {
  for (const viewport of [phone, { width: 820, height: 900 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport)
    const { width } = viewport
    await page.evaluate(() => window.scrollTo(0, 0))
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.screenshot({
        path: resolve(dir, name + '-' + width + '-' + colorScheme + '.png'),
        fullPage: true,
        animations: 'disabled',
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
}
async function fixtures(page: Page) {
  await page.route('**/admin/users', async (route) => {
    const response = await route.fetch()
    const json = (await response.json()) as { users: { name: string; email: string }[] }
    for (const [index, user] of json.users.entries()) {
      user.name = '林晓晴 · 影像制作中心联合项目负责人'
      user.email = 'studio.production.operations+account.longname.' + index + '@example.test'
    }
    await route.fulfill({ response, json })
  })
  await page.route('**/usage/summary', async (route) => {
    const response = await route.fetch()
    const json = (await response.json()) as { counts: { ledgerEntries: number }; ledgerEntries: unknown[] }
    json.counts.ledgerEntries = 3
    json.ledgerEntries = [1, 2, 3].map((id) => ({
      id: String(id),
      unit: 'compute_ms',
      kind: 'reserve',
      taskId: 'task' + id,
      reservationId: String(id),
      reason: '流水编号 ' + id,
      reservedDelta: 1,
      settledDelta: 0,
      reversedDelta: 0,
    }))
    await route.fulfill({ response, json })
  })
}

test('管理事务按需核对同名成员、流水和诊断，返回不重复读取', async ({ page }) => {
  const blocked: string[] = []
  const services = await startModelWebServices()
  try {
    await blockExternal(page, services.webBase, blocked)
    await seedAdminFixtures(services)
    await loginAs(page, services)
    await fixtures(page)
    const records: RequestRecord[] = []
    recordRequests(page, records)
    await page.goto(
      services.webBase + '/workbench/admin?workspaceId=' + services.workspaceId + '&workbench=ic',
    )
    await expect(page.getByTestId('admin-user-row')).toHaveCount(2)
    await matrix(page, 'members')
    await openAdminSection(page, 'usage')
    await expect(page.getByTestId('admin-usage-ledger-row')).toHaveCount(3)
    await matrix(page, 'usage')
    await openAdminSection(page, 'logs')
    const log = page.getByTestId('admin-log-row').first()
    await expect(log).toBeVisible()
    await matrix(page, 'logs')
    console.log(sectionLoads(records))
    await page.setViewportSize(phone)
    await openAdminSection(page, 'users')
    const table = page.getByRole('region', { name: '用户与角色表格' })
    expect(await table.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    await expect(table.getByText(/longname\.1@example.test/u)).toBeVisible()
    await expect(page.getByTestId('admin-users-section')).toContainText('只读')
    await openAdminSection(page, 'logs')
    const diagnostic = log.getByText('诊断', { exact: true })
    await diagnostic.press('Enter')
    await expect(log.getByText('操作者', { exact: true })).toBeVisible()
    await page.screenshot({ path: resolve(dir, 'diagnostic-390-dark.png'), fullPage: true })
    await diagnostic.press('Enter')
    await expect(diagnostic).toBeFocused()
    await page.getByTestId('admin-section-tab-logs').press('ArrowLeft')
    await expect(page.getByTestId('admin-section-tab-usage')).toBeFocused()
    const account = page.locator('summary').filter({ hasText: '预算账户明细' })
    await expect(page.getByTestId('admin-usage-account-row')).toBeHidden()
    await account.press('Enter')
    await expect(page.getByTestId('admin-usage-account-row')).toBeVisible()
    await account.press('Enter')
    await expect(page.getByRole('button', { name: '查看预算待核' })).toBeInViewport()
    const ledger = page.getByText('流水编号 3')
    await expect(ledger).toBeHidden()
    const toggle = page.locator('summary').filter({ hasText: '账本流水' })
    await toggle.press('Enter')
    await expect(ledger).toBeVisible()
    await matrix(page, 'expanded')
    await toggle.press('Enter')
    await expect(toggle).toBeFocused()
    expect(sectionLoads(records)).toEqual(['users', 'usage', 'logs'])
    expect(records.filter((r) => r.path.includes('/usage/reviews'))).toEqual([])
    expect(records.filter((r) => r.method !== 'GET')).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
