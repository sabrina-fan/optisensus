import { budgetEntitlementId } from './support/model-budget-web-api.mts'
import {
  captureDrawer,
  checkBudgetInput,
  createCapTask,
  rejectZero,
} from './support/jm-009-budget-checks.mts'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  assertNoSecretLeak,
  expectNotice,
  loginNarration,
  recordNarrationTraffic,
  waitNarrationPage,
  type NarrationTraffic,
} from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import {
  createGenerationTaskViaApi,
  getGenerationViaApi,
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  WEB_GEN_PROFILE,
  getBudgetViaApi,
  getTaskViaApi,
  ownerApi,
  submitGenerationViaApi,
} from './support/jm-010-generation-web-flow.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

const SCRIPT =
  '欢迎来到今天的费用估算与预算控制合成测试，我们先说明本次分段报价的规则。' +
  '第一段按七二零分辨率普通模式计算参考费用，并记录当前的报价签名摘要。' +
  '第二段按四八零分辨率样片模式计算后续费用，支持独立预留、取消释放与结算。' +
  '修改分段时长或模型参数后必须重新报价，并且旧报价签名不能再继续提交预留。' +
  '当额度不足或回执异常待核对时，系统必须暂停下一次付费提交并保持账本一致。'

let services: NarrationWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices({
    budgetProtocol: 'legacy',
    screenshotDir: test.info().outputPath('budget'),
    label: 'JM-009',
    batch: 'jm009web',
    email: 'web-jm-009-owner@example.test',
    viewerEmail: 'web-jm-009-viewer@example.test',
  })
})

test.afterAll(async () => {
  await services?.close()
})

async function seedPricingRules(page: Page): Promise<void> {
  const entitlementId = await budgetEntitlementId(
    services.apiBase,
    services.ownerCookie,
    services.workspaceId,
    'jm',
  )
  const url = `${services.webBase}/api/workbench/workspaces/${services.workspaceId}/workbenches/jm/usage/pricing-rules`
  for (const [taskKind, estimateAmount] of [
    ['jm_video_720p', 20],
    ['jm_video_480p', 9],
  ] as const) {
    const res = await page.request.post(url, {
      data: {
        entitlementId,
        taskKind,
        operation: 'video.generate',
        model: 'synthetic-video-v1',
        terms: [
          {
            unit: 'provider_fee_micros',
            estimateAmount,
            multiplierNumerator: 1,
            multiplierDenominator: 1,
          },
        ],
      },
    })
    expect(res.status(), await res.text()).toBe(201)
  }
}

async function openOwner(page: Page): Promise<{ blocked: string[]; traffic: NarrationTraffic }> {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services)
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, true)
  return { blocked, traffic }
}

async function createAndVerifyBudgetPaused(page: Page): Promise<string> {
  await page.getByTestId('narration-task-new').click()
  await page.getByTestId('narration-task-name').fill('合成费用预算验收任务')
  await page.getByTestId('narration-task-script').fill(SCRIPT)
  await page.getByTestId('narration-task-scene').fill('安静的米色客厅')
  await page.getByTestId('narration-task-speed').fill('4')
  await page.getByTestId('narration-task-budget').fill('1')
  await page.getByTestId('narration-duration-source').selectOption('text')
  await page.getByTestId('narration-expected-seconds').fill('38')
  await page.getByTestId('narration-model-select').selectOption('video-primary')
  await page.getByTestId('model-param-prompt').fill('合成主模型提示')
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'POST', '/jm/tasks', 201)
  await expectNotice(page, 'ok', '草稿已保存（v1）')
  const taskId = await page.getByTestId('narration-task-item').first().getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  await expect(page.getByTestId('narration-budget-panel')).toBeVisible()
  await expect(page.getByTestId('narration-budget-status')).toContainText('已暂停')
  await page.getByTestId('narration-budget-panel').scrollIntoViewIfNeeded()
  await services.screenshot(page, '01-unverified-pricing-paused.png')

  await seedPricingRules(page)
  await clickAndAwait(page, page.getByTestId('narration-budget-refresh'), 'GET', '/budget', 200)
  await expect(page.getByTestId('narration-budget-row-1')).toContainText('720p')
  await expect(page.getByTestId('narration-budget-row-2')).toContainText('480p')
  await expect(page.getByTestId('narration-budget-shortfall')).not.toHaveText('差额 0')
  await expect(page.getByTestId('narration-budget-reserve-1')).toBeDisabled()
  await services.screenshot(page, '02-shortfall-paused-v1.png')
  return taskId!
}

async function submitRealBudgetGeneration(taskId: string) {
  await getTaskViaApi(services, taskId)
  const applied = await ownerApi(
    services,
    'POST',
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/jm/projects/${services.projectId}/jm/tasks/${taskId}/apply-library`,
    { libraryId: services.authorizedLibraryId },
  )
  expect(applied.status, applied.text).toBe(200)
  const attempt = await submitGenerationViaApi(services, taskId, 1, 'web-jm-009-gen-1')
  expect(attempt.status).toBe('succeeded')
  expect(attempt.providerRequestId).toBeTruthy()
  expect(attempt.invocationId).toBeTruthy()
  return attempt
}

async function verifyRequoteReserveReleaseAndSettle(page: Page, taskId: string): Promise<void> {
  // Budget 0 rejected and preserves old value.
  await rejectZero(page, services, taskId)
  await expectNotice(page, 'error', '大于 0')

  // Raise task budget to 1200 -> shortfall clears.
  await page.getByTestId('narration-budget-cap-input').fill('1200')
  await clickAndAwait(page, page.getByTestId('narration-budget-cap-save'), 'PUT', '/budget', 200)
  await expect(page.getByTestId('narration-budget-shortfall')).toContainText('差额 0')
  await expect(page.getByTestId('narration-budget-status')).toContainText('可提交')
  await services.screenshot(page, '03-budget-raised-v2.png')

  // Modify segment durations to 10s / 10s -> re-quote updates to 200 / 90.
  await page.getByTestId('narration-segment-duration-0').fill('10')
  await page.getByTestId('narration-segment-duration-1').fill('10')
  await clickAndAwait(page, page.getByTestId('narration-segments-save'), 'PUT', '/segments', 200)
  await expect(page.getByTestId('narration-budget-row-1')).toContainText('200')
  await expect(page.getByTestId('narration-budget-row-2')).toContainText('90')

  // Reserve segment 1 -> separated reserved=200, actual=0.
  await clickAndAwait(page, page.getByTestId('narration-budget-reserve-1'), 'POST', '/budget/reserve', 200)
  await expect(page.getByTestId('narration-budget-reserved-total')).toContainText('200')
  await expect(page.getByTestId('narration-budget-actual-total')).toContainText('0')
  await expect(page.getByTestId('narration-budget-reconcile')).toContainText('已对账')
  await services.screenshot(page, '04-segment-reserved-v4.png')
  const summary = page.locator('small').filter({ hasText: '已花费' })
  await summary.screenshot({ path: services.screenshotDir + '/reserved-summary.png' })
  await expect(summary).toContainText('本轮占用 200 微元')
  await expect(summary).toContainText('已预留 200 微元')
  await expect(summary).toContainText('净实耗 0 微元')
  await expect(summary).toContainText('旧支出 0 微元')
  await expect(summary).toContainText('已花费 0 微元')
  const original = page.viewportSize()!
  await page.setViewportSize({ width: 320, height: 568 })
  await expect(summary).toBeVisible()
  expect(await summary.evaluate((node) => node.getBoundingClientRect().right <= innerWidth)).toBe(true)
  await summary.screenshot({ path: services.screenshotDir + '/reserved-narrow.png' })
  await page.setViewportSize(original)

  // Release segment 1 via UI -> reserved=0, balanced.
  const releaseBtn = page.locator('[data-testid^="narration-budget-release-"]').first()
  const requestId = (await releaseBtn.getAttribute('data-testid'))!.replace('narration-budget-release-', '')
  await clickAndAwait(page, releaseBtn, 'POST', '/release', 200)
  await expect(page.getByTestId('narration-budget-reserved-total')).toContainText('0')
  await expect(summary).toContainText('本轮占用 0 微元')
  await expect(page.getByTestId('narration-budget-reconcile')).toContainText('已对账')
  expect(requestId.length).toBeGreaterThan(0)

  // Submit a real generation via local simulator receipt, then refresh UI to verify Web/API consistency.
  const attempt = await submitRealBudgetGeneration(taskId)
  const budget = await getBudgetViaApi(services, taskId)
  const request = budget.requests.find((entry) => entry.segment_index === 1 && entry.status === 'settled')
  expect(request, JSON.stringify(budget)).toBeTruthy()
  expect(request!.measured_quantity).toBe(80)
  expect(budget.actual_spent_total).toBe(80)
  expect(budget.reserved_total).toBe(0)
  expect(budget.reconciliation.balanced).toBe(true)
  await clickAndAwait(page, page.getByTestId('narration-budget-refresh'), 'GET', '/budget', 200)
  await expect(page.getByTestId('narration-budget-actual-total')).toContainText('80')
  await expect(page.getByTestId('narration-budget-reserved-total')).toContainText('0')
  await expect(page.getByTestId('narration-budget-reconcile')).toContainText('已对账')
  await services.screenshot(page, '05-settled-reconciled-v6.png')
  await expect(summary).toContainText('已花费 80 微元')
  await expect(summary).toContainText('已预留 0 微元')
  await expect(summary).toContainText('净实耗 80 微元')
  await summary.screenshot({ path: services.screenshotDir + '/settled-summary.png' })
  expect(attempt.providerRequestId).toBeTruthy()
}

test('逐段估算、预算不足阻断、时长重报价、预留释放与实耗对账 Web/API 一致', async ({ page }) => {
  const { blocked, traffic } = await openOwner(page)
  const taskId = await createAndVerifyBudgetPaused(page)
  await verifyRequoteReserveReleaseAndSettle(page, taskId)
  expect(services.simulator.operations).toHaveLength(1)
  await assertNoSecretLeak(page, traffic, services, 1)
  expect(blocked).toEqual([])
})

test('只读成员可查看预算预估、预留、实耗与对账明细，全部写操作禁用', async ({ page }) => {
  const expectedOperations = services.simulator.operations.length
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services, services.viewerEmail)
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, false)
  const item = page.getByTestId('narration-task-item').first()
  const taskId = await item.getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  await clickAndAwait(page, item, 'GET', `/jm/tasks/${taskId}`, 200)
  await expect(page.getByTestId('narration-budget-actual-total')).toContainText('80')
  await expect(page.getByTestId('narration-budget-cap-input')).toBeDisabled()
  await expect(page.getByTestId('jm-cost-summary')).toContainText('已花费 80 微元')
  await expect(page.getByTestId('narration-budget-cap-save')).toBeDisabled()
  await expect(page.getByTestId('narration-budget-reserve-2')).toBeDisabled()
  const writes = traffic.requests.filter(
    (request) => request.url.includes('/api/workbench/') && request.method !== 'GET',
  )
  expect(writes).toEqual([])
  await page.getByTestId('narration-budget-panel').scrollIntoViewIfNeeded()
  await services.screenshot(page, '06-viewer-readonly.png')
  await assertNoSecretLeak(page, traffic, services, expectedOperations)
  expect(services.simulator.operations).toHaveLength(expectedOperations)
  expect(blocked).toEqual([])
})

test('任务预算原文校验拒绝精度丢失，安全边界单次写入', async ({ page }) => {
  const taskId = await createCapTask(services)
  const { blocked } = await openOwner(page)
  await page.locator(`[data-task-id="${taskId}"][data-testid="narration-task-item"]`).click()
  await checkBudgetInput(page, services, taskId)
  expect(blocked).toEqual([])
})

test('供应商费用待核对时保留预留，内部账本平衡不代表结清', async ({ page }) => {
  seedGenerationWebProfiles(services)
  await seedGenerationWebUsage(services)
  const taskId = await createGenerationTaskViaApi(services, {
    name: '合成晨间播报',
    profileKey: WEB_GEN_PROFILE,
    segments: [{ text: '海风吹过树梢。', duration: 5 }],
  })
  services.simulator.setNextUsageOverride({ state: 'unknown', feeUnknown: true })
  const attempt = await submitGenerationViaApi(services, taskId, 1, 'jm009-fee-pending')
  const { blocked } = await openOwner(page)
  await page.locator(`[data-task-id="${taskId}"][data-testid="narration-task-item"]`).click()
  await page.getByRole('button', { name: '预算 5000 微元' }).click()
  const status = page.getByTestId('narration-budget-status')
  const review = page.getByTestId('narration-budget-review')
  await expect(page.getByTestId('narration-budget-reserved-total')).toContainText('500')
  await expect(page.getByTestId('narration-budget-actual-total')).toContainText('0')
  await expect(review).toContainText('供应商费用待核对')
  await expect(review).toContainText('500 微元')
  await expect(status).not.toContainText('可提交')
  await expect(page.getByTestId('narration-budget-reconcile')).toContainText('内部账本已对账')
  await expect(page.getByTestId('narration-budget-reserve-1')).toBeDisabled()
  await captureDrawer(page, 'pending')
  const invocation = services.simulator.invocation(services.namespace, attempt.invocationId!)
  services.simulator.setUsageOverride(invocation!.usageId, undefined)
  await getGenerationViaApi(services, taskId)
  await clickAndAwait(page, page.getByTestId('narration-budget-refresh'), 'GET', '/budget', 200)
  await expect(page.getByTestId('narration-budget-actual-total')).toContainText('80')
  await expect(page.getByTestId('narration-budget-reserved-total')).toContainText('0')
  await expect(review).toHaveCount(0)
  expect(blocked).toEqual([])
})
