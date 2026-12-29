import { videoBill } from './support/jm-cny-gateway.mts'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import {
  createGenerationTaskViaApi,
  openGenerationTask,
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  WEB_GEN_PROFILE,
  getBudgetViaApi,
  getTaskViaApi,
  ownerApi,
} from './support/jm-010-generation-web-flow.mts'
import { captureDrawer } from './support/jm-009-budget-checks.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

let services: NarrationWebServices
test.beforeAll(async () => {
  services = await startNarrationWebServices({
    bill: videoBill(),
    screenshotDir: test.info().outputPath('budget'),
    label: 'JM-009',
    batch: 'jm009credit',
    media: true,
  })
  seedGenerationWebProfiles(services)
  await seedGenerationWebUsage(services)
})
test.afterAll(async () => {
  await services?.close()
})

async function open(page: Page) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  return blocked
}

test('新建可见独立积分与平台预算，默认提交 600 积分', async ({ page }) => {
  const blocked = await open(page)
  await page.getByTestId('narration-task-new').click()
  await expect(page.getByTestId('narration-task-credit-budget')).toHaveValue('600')
  await expect(page.getByTestId('narration-task-budget')).toHaveValue('100')
  await page.getByTestId('narration-task-name').fill('海边')
  await page.getByTestId('narration-task-script').fill('海风轻轻吹过。')
  const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/jm/tasks'))
  await page.getByTestId('narration-task-save').click()
  expect((await sent).postDataJSON()).toMatchObject({
    credit_budget: 600,
    budget_cny: { currency: 'CNY', amount: '100.000000' },
  })
  const version = page.getByTestId('narration-task-version')
  await expect(version).toHaveText('v1')
  const credit = page.getByTestId('narration-task-credit-budget')
  await expect(credit).toHaveValue('600')
  await page.getByRole('button', { name: 'API 预算 100.000000 元' }).click()
  await captureDrawer(page, 'default')
  await page.keyboard.press('Escape')
  const save = page.getByTestId('narration-task-save')
  await credit.fill('1.0000000000000001')
  await save.click()
  await expect(page.getByTestId('narration-form-error')).toContainText('积分')
  await expect(version).toHaveText('v1')
  await credit.fill('731')
  await save.click()
  await expect(version).toHaveText('v2')
  await expect(page.getByTestId('narration-task-credit-budget')).toHaveValue('731')
  await expect(page.getByTestId('narration-task-budget')).toHaveValue('100')
  await page.getByTestId('narration-task-credit-budget').fill('320')
  await page.getByTestId('narration-task-save').click()
  await expect(version).toHaveText('v3')
  const item = page.getByTestId('narration-task-item').filter({ hasText: '海边' })
  await page.getByTestId('narration-task-new').click()
  await item.click()
  await expect(credit).toHaveValue('320')
  await expect(page.getByTestId('narration-budget-cap-input')).toHaveValue('100')
  expect(blocked).toEqual([])
})

async function verifyOccupation(page: Page) {
  const reserve = page.getByTestId('narration-budget-reserve-1')
  const third = page.getByTestId('narration-budget-reserve-3')
  await expect(third).toBeEnabled()
  await clickAndAwait(page, reserve, 'POST', '/budget/reserve', 200)
  await expect(page.getByTestId('narration-budget-reserved-total')).toHaveText('已预留 0.000500 元')
  await page.getByRole('button', { name: '网页积分规划' }).click()
  await expect(
    page.getByTestId('narration-credit-plan').getByText('已占用 0 积分', { exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'API 人民币' }).click()
  await expect(reserve).toBeDisabled()
  await expect(third).toBeDisabled()
  await expect(page.getByTestId('narration-budget-row-3')).toContainText('预算不足')
  const release = page.locator('[data-testid^="narration-budget-release-"]').first()
  await clickAndAwait(page, release, 'POST', '/release', 200)
  await expect(third).toBeEnabled()
  const cap = page.getByTestId('narration-budget-cap-input')
  const save = page.getByTestId('narration-budget-cap-save')
  await cap.fill('0.000499')
  await clickAndAwait(page, save, 'PUT', '/budget', 200)
  await expect(page.getByTestId('narration-budget-row-1')).toContainText('预算不足')
  await expect(reserve).toBeDisabled()
  await expect(page.getByTestId('narration-generation-submit-1')).toBeDisabled()
  await cap.fill('0.000500')
  await clickAndAwait(page, save, 'PUT', '/budget', 200)
  await expect(reserve).toBeEnabled()
}

async function verifyCreditPlan(page: Page) {
  await page.getByRole('button', { name: '网页积分规划' }).click()
  const plan = page.getByTestId('narration-credit-plan')
  await expect(plan.getByText('第 1 段 · 本段预计 100 积分', { exact: true })).toBeVisible()
  await expect(plan.getByText('差额 144 积分', { exact: true })).toBeVisible()
  await expect(plan.getByText('规划上限 100 积分', { exact: true })).toBeVisible()
  await expect(plan.getByText('剩余预估 244 积分', { exact: true })).toBeVisible()
  await captureDrawer(page, 'credit')
  await page.getByRole('button', { name: 'API 人民币' }).click()
}

test('整单预估不足按本段准入，积分规划不能替代平台许可', async ({ page }) => {
  const id = await createGenerationTaskViaApi(services, {
    name: '海风',
    profileKey: WEB_GEN_PROFILE,
    segments: [
      { text: '海风轻轻吹过。', duration: 5 },
      { text: '树梢摇动。', duration: 11 },
      { text: '阳光洒落。', duration: 5 },
    ],
  })
  const saved = await getTaskViaApi(services, id)
  const updated = await ownerApi(
    services,
    'PUT',
    '/v1/workbench/workspaces/' +
      services.workspaceId +
      '/workbenches/jm/projects/' +
      services.projectId +
      '/jm/tasks/' +
      id +
      '/budget',
    {
      expectedVersion: saved.version,
      budget_cny: { currency: 'CNY', amount: '0.000500' },
      credit_budget: 100,
    },
  )
  expect(updated.status).toBe(200)
  const blocked = await open(page)
  await openGenerationTask(page, services, id)
  const submit = page.getByTestId('narration-generation-submit-1')
  const reserve = page.getByTestId('narration-budget-reserve-1')
  await expect(reserve).toBeEnabled()
  await expect(submit).toBeEnabled()
  await expect(page.getByTestId('narration-budget-reserve-2')).toBeDisabled()
  await expect(
    page.getByTestId('jm-price-1').getByText('渠道报价 · 预计 0.000500 元', { exact: true }),
  ).toHaveCount(1)
  await page.getByRole('button', { name: 'API 预算 0.000500 元' }).click()
  await verifyCreditPlan(page)
  await verifyOccupation(page)
  await page.keyboard.press('Escape')
  await expect(submit).toBeEnabled()
  expect(services.simulator.operations).toHaveLength(0)
  await clickAndAwait(page, submit, 'POST', '/generation/submit', 200)
  await expect(page.getByTestId('narration-budget-actual-total')).toHaveText('账本净额 0.000080 元')
  expect(services.simulator.operations).toHaveLength(1)
  expect(await getBudgetViaApi(services, id)).toMatchObject({
    reserved_total: 0,
    actual_spent_total: 80,
    credit_plan: { committed: 0 },
  })
  expect(blocked).toEqual([])
})
