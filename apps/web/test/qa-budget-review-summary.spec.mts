import { test, expect, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginAs } from './support/sh-004-models-web-flow.mts'
import {
  openAdminFromOverview,
  openAdminSection,
  seedAdminFixtures,
  switchAdminWorkbench,
} from './support/ic-012-admin-flow.mts'
import { startModelWebServices, type ModelWebServices } from './support/sh-004-models-web-services.mts'

let services: ModelWebServices
test.beforeAll(async () => {
  services = await startModelWebServices()
  await seedAdminFixtures(services)
})
test.afterAll(async () => services?.close())
const cursor = 'opaque+/&?=#%'
const totals = {
  limitAmount: 500,
  reservedAmount: 21,
  settledAmount: 0,
  reversedAmount: 0,
  availableAmount: 479,
}
const unit = 'compute_ms'
const fee = 'provider_fee_micros'
function feeAccount(id: string, feeCurrency: 'CNY' | null) {
  const amount = (amount: string) => (feeCurrency ? { currency: 'CNY', amount } : null)
  return {
    id,
    unit: fee,
    feeCurrency,
    limitAmount: 300,
    reservedAmount: 0,
    settledAmount: 0,
    reversedAmount: 0,
    availableAmount: 300,
    limitAmountCny: amount('0.000300'),
    reservedAmountCny: amount('0.000000'),
    settledAmountCny: amount('0.000000'),
    reversedAmountCny: amount('0.000000'),
    availableAmountCny: amount('0.000300'),
  }
}
function feeTotal(feeCurrency: 'CNY' | null) {
  return {
    unit: fee,
    feeCurrency,
    limitAmount: '300',
    reservedAmount: '0',
    settledAmount: '0',
    reversedAmount: '0',
    availableAmount: '300',
  }
}
function summary(second: boolean) {
  const rows = Array.from({ length: second ? 1 : 20 }, (_, i) => String(second ? 21 : i + 1))
  return {
    status: 'ok',
    totals,
    counts: { accounts: 22, reservations: 21, ledgerEntries: 21 },
    accounts: second
      ? [feeAccount('yuan', 'CNY'), feeAccount('legacy', null)]
      : rows.map((id) => ({
          ...totals,
          id,
          unit,
          limitAmount: 25,
          reservedAmount: id === '1' ? 21 : 0,
          availableAmount: id === '1' ? 4 : 25,
        })),
    totalsByUnit: [
      feeTotal(null),
      feeTotal('CNY'),
      {
        unit,
        feeCurrency: null,
        limitAmount: '500',
        reservedAmount: '21',
        settledAmount: '0',
        reversedAmount: '0',
        availableAmount: '479',
      },
    ],
    nextCursor: second ? null : cursor,
    reservations: rows.map((id) => ({
      id,
      unit,
      status: 'reserved',
      estimatedAmount: 1,
      measuredQuantity: null,
      settledAmount: 0,
      reversedAmount: 0,
      executionId: null,
      usageId: null,
    })),
    ledgerEntries: rows.map((id) => ({
      id,
      unit,
      kind: 'reserve',
      taskId: 'task' + id,
      reservationId: id,
      reason: '流水编号 ' + id,
      reservedDelta: 1,
      settledDelta: 0,
      reversedDelta: 0,
    })),
  }
}
const next = (page: Page) => page.getByRole('button', { name: '加载更多明细' })
async function open(page: Page) {
  const blocked: string[] = [],
    queries: string[] = [],
    writes: string[] = [],
    markers: (string | undefined)[] = []
  await blockExternal(page, services.webBase, blocked)
  await loginAs(page, services)
  await openAdminFromOverview(page, services)
  await page.route('**/usage/summary*', (route) => {
    const r = route.request(),
      url = new URL(r.url())
    queries.push(url.search)
    markers.push(r.headers()['x-admin-usage-page'])
    return route.fulfill({ json: summary(url.searchParams.get('cursor') === cursor) })
  })
  page.on('request', (r) => {
    if (r.url().includes('/usage/') && r.method() !== 'GET') writes.push(r.method())
  })
  await openAdminSection(page, 'usage')
  await expect(page.getByTestId('admin-usage-counts')).toContainText('预占 21 · 账本 21')
  await expect(page.getByTestId('admin-usage-ledger-row')).toHaveCount(20)
  await expect(page.getByTestId('admin-usage-account-row')).toHaveCount(20)
  await expect(page.getByTestId('admin-usage-cny-limit')).toHaveText('0.000300 元')
  await expect(page.getByTestId('admin-usage-unknown-limit')).toHaveText('待核对')
  await expect(next(page)).toBeVisible()
  expect(queries).toEqual([''])
  expect(markers).toEqual(['20'])
  return { queries, writes, blocked }
}
test('管理用量连续翻页，原地址首读一次，全量数字与逐笔明细分开', async ({ page }) => {
  const { queries, writes, blocked } = await open(page)
  await next(page).evaluate((node) => {
    if (node instanceof HTMLButtonElement) {
      node.click()
      node.click()
    }
  })
  await expect(page.getByTestId('admin-usage-ledger-row')).toHaveCount(21)
  await expect(page.getByTestId('admin-usage-reservation-row')).toHaveCount(21)
  await expect(page.getByTestId('admin-usage-ledger-row').last()).toContainText('流水编号 21')
  await expect(page.getByTestId('admin-usage-counts')).toContainText('预占 21 · 账本 21')
  await expect(next(page)).toHaveCount(0)
  await expect(page.getByTestId('admin-usage-account-row')).toHaveCount(22)
  await expect(page.getByTestId('admin-usage-cny-limit')).toHaveText('0.000300 元')
  await expect(page.getByTestId('admin-usage-unknown-limit')).toHaveText('待核对')
  await expect(page.getByTestId('admin-usage-limit')).toHaveText(['300', '500'])
  expect(queries).toEqual(['', '?pageSize=20&cursor=' + encodeURIComponent(cursor)])
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})
test('翻页前已撤权，不取下页且清除旧账', async ({ page }) => {
  const { queries, writes, blocked } = await open(page)
  await page.route(services.webBase + '/api/workbench/workbenches', (r) =>
    r.fulfill({ json: { status: 'ok', workspaces: [] } }),
  )
  await next(page).click()
  await expect(page.getByTestId('admin-section-panel-usage').getByRole('alert')).toContainText('权限')
  await expect(page.getByTestId('admin-usage-counts')).toHaveCount(0)
  await expect(page.getByTestId('admin-usage-ledger-row')).toHaveCount(0)
  expect(queries).toEqual([''])
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})
test('切换工作台丢弃旧游标和迟到流水', async ({ page }) => {
  const { writes, blocked } = await open(page)
  let release: () => void = () => {}
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/usage/summary?*', async (r) => {
    await wait
    await r.fulfill({ json: summary(true) })
  })
  const requested = page.waitForRequest((r) => r.url().includes('/usage/summary?'), { timeout: 5000 })
  await next(page).click()
  await requested
  try {
    await switchAdminWorkbench(page, 'cy')
  } finally {
    release()
  }
  await expect(page.getByText('流水编号 21')).toHaveCount(0)
  await expect(page.getByTestId('admin-usage-ledger-row')).toHaveCount(20)
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})

test('续页失败按原游标重试，403 清理整页', async ({ page }) => {
  const { blocked, writes } = await open(page)
  const urls: string[] = []
  await page.route('**/usage/summary?*', (r) => {
    urls.push(r.request().url())
    return r.fulfill({ status: urls.length === 1 ? 503 : 403, json: { code: 'UNAVAILABLE' } })
  })
  await next(page).click()
  await expect(page.getByTestId('admin-usage-section').getByRole('alert')).toContainText('加载失败')
  await expect(page.getByTestId('admin-usage-ledger-row')).toHaveCount(20)
  await next(page).click()
  await expect(page.getByTestId('admin-section-panel-usage').getByRole('alert')).toContainText('权限')
  await expect(page.getByTestId('admin-usage-ledger-row')).toHaveCount(0)
  expect(urls).toHaveLength(2)
  expect(urls[0]).toBe(urls[1])
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})
