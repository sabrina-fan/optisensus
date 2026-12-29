import { createWorkspace, grantEntitlement } from './support/permissions-web-api.mts'
import { expect, test, type Page } from '@playwright/test'
import { button, panel, matrix } from './qa-budget-review-support.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  openAdminFromOverview,
  openAdminSection,
  seedAdminFixtures,
  switchAdminWorkbench,
  verifyMemberDenied,
} from './support/ic-012-admin-flow.mts'
import { loginAs } from './support/sh-004-models-web-flow.mts'
import { startModelWebServices, type ModelWebServices } from './support/sh-004-models-web-services.mts'

let services: ModelWebServices
test.beforeAll(async () => {
  services = await startModelWebServices()
  await seedAdminFixtures(services)
})
test.afterAll(async () => services?.close())

async function open(page: Page) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await loginAs(page, services)
  await openAdminFromOverview(page, services)
  const requests: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path.includes('/usage/') || path === '/api/workbench/workbenches')
      requests.push(r.method() + ' ' + path.split('/').at(-1))
  })
  await openAdminSection(page, 'usage')
  await expect(page.getByTestId('admin-usage-counts')).toContainText('预算账户 1')
  expect(requests).toEqual(['GET summary'])
  return { blocked, requests }
}

test('BPA-06 按需查看待核明细，取消无写入', async ({ page }) => {
  const { blocked, requests } = await open(page)
  await matrix(page, 'closed')
  await expect(page.getByRole('button', { name: '查看预算待核' })).toBeVisible()
  expect(requests).toEqual(['GET summary'])
  const writes = await mock(page, 'lost')
  await button(page, '查看预算待核').click()
  await button(page, '查看详情').click()
  await expect(panel(page)).toContainText('预估 0.000300 元')
  await expect(panel(page)).toContainText('实扣 未知')
  await expect(panel(page)).toContainText('预估 1000')
  await button(page, '批准结算').click()
  await expect(page.getByLabel(/批准实扣 · 供应商/u)).toHaveValue('')
  await matrix(page, 'detail')
  await page.getByLabel(/批准实扣 · 供应商/u).fill('0.00035')
  await page.getByLabel(/批准实扣 · compute_ms/u).fill('1200')
  await confirm(page)
  await expect(panel(page)).toContainText('0.000350 元')
  await button(page, '取消').click()
  expect(requests).toEqual(['GET summary', 'GET workbenches', 'GET reviews', 'GET br_01'])
  await switchAdminWorkbench(page, 'cy')
  await expect(page.getByText(/user_01/u)).toHaveCount(0)
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})

const item = {
  reviewId: 'br_01',
  taskId: 'task_frame_01',
  projectId: 'project_01',
  userId: 'user_01',
  model: 'frame-model',
  status: 'review_required',
  reason: 'measured_usage_missing:compute_ms',
  reservationCount: 2,
  units: ['provider_fee_micros', 'compute_ms'],
  version: 7,
}
function detail(settled: boolean) {
  const review = { ...item, status: settled ? 'settled' : item.status }
  const reservations = ['provider_fee_micros', 'compute_ms'].map((unit, index) => ({
    taskId: item.taskId,
    userId: item.userId,
    model: item.model,
    id: 'res_' + index,
    accountId: 'account_' + index,
    workspaceId: services.workspaceId,
    workbench: 'ic',
    ownerNamespace: services.namespaces.ic,
    projectId: item.projectId,
    reviewId: item.reviewId,
    reviewVersion: item.version,
    ...(index === 0 ? { feeCurrency: 'CNY' } : {}),
    unit,
    status: settled ? 'settled' : 'reserved',
    estimatedAmount: index ? 1000 : 300,
    settledAmount: settled ? (index ? 1200 : 450) : 0,
    reversedAmount: 0,
    measuredQuantity: null,
  }))
  const accounts = reservations.map(
    ({ accountId, workspaceId, workbench, ownerNamespace, model, userId, unit, feeCurrency }) => ({
      id: accountId,
      workspaceId,
      workbench,
      ownerNamespace,
      model,
      userId,
      unit,
      feeCurrency,
    }),
  )
  return { accounts, review: { ...review, reservations }, reconciliation: { consistent: true } }
}
type Body = Record<string, unknown>
type Scenario = 'settle' | 'lost' | 'conflict' | 'denied' | 'ok' | 'rejected' | 'mismatch'
const refusals: Partial<Record<Scenario, { status: number; json: { code: string } }>> = {
  denied: { status: 403, json: { code: 'ROLE_FORBIDDEN' } },
  conflict: { status: 409, json: { code: 'BUDGET_REVIEW_CONFLICT' } },
  rejected: { status: 400, json: { code: 'INVALID_INPUT' } },
}
async function mock(page: Page, scenario: Scenario) {
  const writes: Body[] = []
  const base = '/api/workbench/workspaces/' + services.workspaceId + '/workbenches/ic/usage/reviews'
  await page.route(
    (url) => url.origin === services.webBase && url.pathname.startsWith(base),
    async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.pathname === base) {
        const status = url.searchParams.get('status') === 'all' ? 'settled' : item.status
        return route.fulfill({ json: { status: 'ok', reviews: [{ ...item, status }] } })
      }
      if (url.pathname === base + '/br_01') {
        expect(url.searchParams.get('projectId')).toBe(item.projectId)
        const data = detail(scenario === 'ok')
        if (scenario === 'mismatch') data.review.projectId = 'other'
        return route.fulfill({ json: data })
      }
      expect(url.pathname).toBe(base + '/br_01/actions')
      expect(request.method()).toBe('POST')
      const body = request.postDataJSON() as Body
      writes.push(body)
      if (scenario === 'lost' && writes.length === 1) return route.abort()
      const refusal = refusals[scenario]
      if (refusal) return route.fulfill(refusal)
      const result = detail(scenario === 'ok')
      const afterStatus = scenario === 'settle' ? 'settled' : scenario === 'ok' ? 'reversed' : 'released'
      return route.fulfill({
        json: {
          ...result,
          review: { ...result.review, status: afterStatus },
          replayed: writes.length > 1,
          action: { ...body, afterStatus, reviewId: item.reviewId, taskId: item.taskId },
        },
      })
    },
  )
  return writes
}
async function inspect(page: Page, scenario: Scenario) {
  const counters = await open(page)
  const writes = await mock(page, scenario)
  await button(page, '查看预算待核').click()
  await expect(panel(page)).toContainText('缺少实测用量')
  expect(counters.requests).toEqual(['GET summary', 'GET workbenches', 'GET reviews'])
  if (scenario === 'ok') await button(page, '查看全部记录').click()
  await button(page, '查看详情').click()
  if (scenario !== 'mismatch') await expect(panel(page)).toContainText('用户 user_01')
  return { ...counters, writes }
}
async function confirm(page: Page) {
  await page.getByLabel('处理原因').fill('已核对本单')
  await page.getByLabel('核实依据').fill('记录 029')
  await button(page, '核对提交内容').click()
}
test('游标翻页直到第 201 条，重复点击只取一页，切换筛选清空游标', async ({ page }) => {
  const { blocked, requests } = await open(page)
  const writes = await mock(page, 'lost')
  const path =
    services.webBase + '/api/workbench/workspaces/' + services.workspaceId + '/workbenches/ic/usage/reviews'
  const tokens = [null, 'opaque+/= ?&%', 'page#3:+/']
  const cursors: (string | null)[] = []
  await page.route(
    (url) => url.href.split('?')[0] === path,
    (route) => {
      const url = new URL(route.request().url())
      const cursor = url.searchParams.get('cursor')
      cursors.push(cursor)
      const index = tokens.indexOf(cursor)
      expect(index).toBeGreaterThanOrEqual(0)
      const reviews =
        index === 2
          ? [item]
          : Array.from({ length: 100 }, (_, n) => ({
              ...item,
              reviewId: 'br_page_' + index + '_' + n,
              model: 'model_' + (100 * index + n + 1),
            }))
      return route.fulfill({ json: { status: 'ok', reviews, nextCursor: tokens[index + 1] ?? null } })
    },
  )
  await button(page, '查看预算待核').click()
  await expect(panel(page)).toContainText('model_100')
  const next = button(page, '下一页')
  await expect(next).toBeVisible()
  await next.evaluate((node) => {
    if (node instanceof HTMLButtonElement) {
      node.click()
      node.click()
    }
  })
  await expect(panel(page)).toContainText('model_200')
  await next.click()
  await expect(panel(page)).toContainText('frame-model')
  await expect(next).toHaveCount(0)
  await matrix(page, 'third')
  await button(page, '查看详情').click()
  await expect(panel(page)).toContainText('用户 user_01')
  await button(page, '返回列表').click()
  await button(page, '上一页').click()
  await expect(panel(page)).toContainText('model_101')
  await button(page, '查看全部记录').click()
  await expect(panel(page)).toContainText('model_1 ·')
  await page.route(services.webBase + '/api/workbench/workbenches', (route) =>
    route.fulfill({ json: { status: 'ok', workspaces: [] } }),
  )
  await next.click()
  await expect(page.getByTestId('admin-section-panel-usage').getByRole('alert')).toContainText('权限')
  await expect(panel(page)).toHaveCount(0)
  await expect(page.getByTestId('admin-usage-counts')).toHaveCount(0)
  expect(cursors).toEqual([...tokens, tokens[1], null])
  expect(requests.filter((r) => r === 'GET reviews')).toHaveLength(5)
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})

test('回执丢失后只按同一意图重试，幂等回执刷新源账本一次', async ({ page }) => {
  const { blocked, writes, requests } = await inspect(page, 'lost')
  await button(page, '释放预占').click()
  await confirm(page)
  await expect(panel(page)).toContainText('释放本单全部预占')
  await button(page, '确认释放预占').click()
  await button(page, '按原记录重试').click()
  await expect(page.getByText(/未重复记账/u)).toBeVisible()
  await expect(page.getByTestId('admin-usage-counts')).toBeVisible()
  expect(writes).toHaveLength(2)
  expect(writes[0]).toEqual({
    action: 'release',
    expectedVersion: 7,
    reason: '已核对本单',
    basis: '记录 029',
    projectId: item.projectId,
    entitlementId: expect.any(String),
    idempotencyKey: expect.stringMatching(/^[\da-f-]{36}$/u),
  })
  expect(writes[1]).toEqual(writes[0])
  expect(requests).toEqual([
    'GET summary',
    'GET workbenches',
    'GET reviews',
    'GET br_01',
    'POST actions',
    'POST actions',
    'GET summary',
  ])
  expect(blocked).toEqual([])
})
for (const scenario of ['conflict', 'denied', 'rejected'] as const) {
  test('核实失败清空旧处置，禁止自动重放 ' + scenario, async ({ page }) => {
    const { writes, blocked, requests } = await inspect(page, scenario)
    await button(page, '标记已核实').click()
    await confirm(page)
    await button(page, '确认标记已核实').click()
    await expect(page.getByTestId('admin-section-panel-usage').getByRole('alert')).toContainText(
      { conflict: '冲突', denied: '权限', rejected: '被拒绝' }[scenario],
    )
    await expect(button(page, '按原记录重试')).toHaveCount(0)
    await expect(page.getByText(/user_01/u)).toHaveCount(0)
    if (scenario === 'denied') await expect(page.getByTestId('admin-usage-counts')).toHaveCount(0)
    else await button(page, '重新加载').click()
    expect(writes).toHaveLength(1)
    expect(requests.filter((r) => r.startsWith('POST'))).toEqual(['POST actions'])
    expect(blocked).toEqual([])
  })
}
test('已结算记录须明确选择冲正，未填写的单位不提交', async ({ page }) => {
  const { writes, blocked } = await inspect(page, 'ok')
  await expect(panel(page)).toContainText('实扣 0.000450 元')
  await button(page, '冲正实扣').click()
  await page.getByLabel(/冲正数量 · 供应商/u).fill('0.0001')
  await confirm(page)
  expect(writes).toEqual([])
  await button(page, '确认冲正实扣').click()
  await expect(page.getByText('冲正实扣成功。')).toBeVisible()
  expect(writes).toHaveLength(1)
  expect(writes[0]?.amounts).toEqual([
    { reservationId: 'res_0', amountCny: { currency: 'CNY', amount: '0.000100' } },
  ])
  expect(blocked).toEqual([])
})
test('错项目详情不可写', async ({ page }) => {
  const { writes, blocked } = await inspect(page, 'mismatch')
  await expect(page.getByTestId('admin-section-panel-usage').getByRole('alert')).toContainText('无法核对')
  await expect(button(page, '释放预占')).toHaveCount(0)
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})
test('普通成员无管理入口，待核不请求', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/usage/reviews')) requests.push(r.url())
  })
  await verifyMemberDenied(page, services)
  await expect(panel(page)).toHaveCount(0)
  expect(requests).toEqual([])
  expect(blocked).toEqual([])
})
test('展开时已撤权，清空用量且不请求待核列表', async ({ page }) => {
  const { blocked, requests } = await open(page)
  await page.route(services.webBase + '/api/workbench/workbenches', (route) =>
    route.fulfill({ json: { status: 'ok', workspaces: [] } }),
  )
  await button(page, '查看预算待核').click()
  await expect(page.getByTestId('admin-section-panel-usage').getByRole('alert')).toContainText('权限')
  await expect(page.getByTestId('admin-usage-counts')).toHaveCount(0)
  expect(requests).toEqual(['GET summary', 'GET workbenches'])
  expect(blocked).toEqual([])
})
test('结算需手填每一项，明确零值，重复确认只写一次', async ({ page }) => {
  const { blocked, writes } = await inspect(page, 'settle')
  await button(page, '批准结算').click()
  await confirm(page)
  await expect(button(page, '确认批准结算')).toHaveCount(0)
  await page.getByLabel(/批准实扣 · 供应商/u).fill('0')
  await page.getByLabel(/批准实扣 · compute_ms/u).fill('1240')
  await button(page, '核对提交内容').click()
  expect(writes).toEqual([])
  await button(page, '确认批准结算').evaluate((node) => {
    if (node instanceof HTMLButtonElement) {
      node.click()
      node.click()
    }
  })
  await expect(page.getByText('批准结算成功。')).toBeVisible()
  expect(writes).toHaveLength(1)
  expect(writes[0]?.amounts).toEqual([
    { reservationId: 'res_0', amountCny: { currency: 'CNY', amount: '0.000000' } },
    { reservationId: 'res_1', amount: 1240 },
  ])
  expect(blocked).toEqual([])
})
test('切换工作空间清除确认内容，空账本不展示入口', async ({ page }) => {
  const other = await createWorkspace(services.apiBase, services.email, '第二合成空间')
  await grantEntitlement(services.apiBase, services.ownerCookie, other, 'ic')
  const { blocked, writes } = await inspect(page, 'lost')
  await button(page, '释放预占').click()
  await confirm(page)
  await expect(panel(page)).toContainText('记录 029')
  await page.locator('[data-testid="admin-workbench-link"][data-workspace-id="' + other + '"]').click()
  await expect(page.getByTestId('admin-workspace')).toHaveText('第二合成空间')
  await expect(page.getByTestId('admin-usage-counts')).toContainText('预算账户 0')
  await expect(panel(page)).toHaveCount(0)
  await expect(page.getByText(/记录 029/u)).toHaveCount(0)
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})

test('非法版本不得进入确认，循环游标不得继续翻页', async ({ page }) => {
  const { blocked, requests } = await open(page)
  const versions = [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]
  await page.route(services.webBase + '/**/usage/reviews*', (route) => {
    const version = versions.shift()
    const cursor = new URL(route.request().url()).searchParams.get('cursor')
    return route.fulfill({
      json: {
        status: 'ok',
        reviews: [{ ...item, version: version ?? item.version }],
        nextCursor: cursor ?? 'repeat',
      },
    })
  })
  await button(page, '查看预算待核').click()
  for (let n = 0; n < 4; n++) {
    await expect(panel(page).getByRole('alert')).toContainText('无法核对')
    await expect(button(page, '查看详情')).toHaveCount(0)
    await button(page, '重新加载').click()
  }
  await button(page, '下一页').click()
  await expect(panel(page).getByRole('alert')).toContainText('无法核对')
  await expect(button(page, '下一页')).toHaveCount(0)
  expect(requests.filter((r) => r === 'GET reviews')).toHaveLength(6)
  expect(requests.filter((r) => r.startsWith('POST'))).toEqual([])
  expect(blocked).toEqual([])
})
