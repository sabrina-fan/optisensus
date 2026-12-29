import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  applyExpiredThenAuthorized,
  assertGenerateBlockedWithoutMaterial,
  assertModelsAndBudget,
  assertNoSecretLeak,
  createDraft,
  editAndSave,
  loginNarration,
  openNarrationFromDetail,
  recordNarrationTraffic,
  reloadAndReopen,
  restoreModelAndCheckReady,
  revokeModelAndBlock,
  verifyViewerReadonly,
} from './support/jm-001-narration-web-flow.mts'
import {
  narrationWebScreenshot,
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'

let services: NarrationWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

async function openDraftPage(page: Page) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services)
  await openNarrationFromDetail(page, services)
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/jm/tasks'))
      writes.push(request.method())
  })
  return { blocked, traffic, writes }
}

test('零预算拒绝保存，再次进入同类新稿保留未保存输入', async ({ page }) => {
  const { blocked, traffic, writes } = await openDraftPage(page)
  await page.getByTestId('narration-task-new').click()
  await page.getByTestId('narration-task-name').fill('口播预算校验')
  await page.getByTestId('narration-task-script').fill('清晨的公园刚刚开门。')
  await page.getByTestId('narration-task-budget').fill('0')
  await page.getByTestId('narration-task-save').click()
  const error = page.getByTestId('narration-form-error')
  await expect(error).toHaveText('人民币预算须大于 0，最多 6 位小数，且不超过 9007199254.740991 元')
  await expect(page.getByTestId('narration-task-version')).toHaveText('未保存')
  await expect(page.getByTestId('narration-task-script')).toHaveValue('清晨的公园刚刚开门。')
  expect(writes).toEqual([])
  await error.evaluate((node) => node.scrollIntoView({ block: 'start' }))
  await page.screenshot({ path: '../../.cache/qa-regression/jm-001-zero.png' })
  await page.getByTestId('narration-task-new').click()
  await expect(page.getByTestId('narration-task-name')).toHaveValue('口播预算校验')
  await expect(page.getByTestId('narration-task-script')).toHaveValue('清晨的公园刚刚开门。')
  expect(writes).toEqual([])
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('按平台身份查看授权模型、预算与撤权状态，编辑保存并重开可编辑口播任务', async ({ page }) => {
  const { blocked, traffic, writes } = await openDraftPage(page)
  await assertModelsAndBudget(page)
  await narrationWebScreenshot(page, '01-models-budget.png')
  const taskId = await createDraft(page)
  expect(writes).toEqual(['POST'])
  await assertGenerateBlockedWithoutMaterial(page)
  await narrationWebScreenshot(page, '02-draft-before-material.png')
  await applyExpiredThenAuthorized(page, services)
  await narrationWebScreenshot(page, '03-applied-library-v2.png')
  await editAndSave(page, taskId)
  await narrationWebScreenshot(page, '04-edited-saved-v3.png')
  await reloadAndReopen(page, services, taskId)
  await narrationWebScreenshot(page, '05-reopened-v3.png')
  await revokeModelAndBlock(page, services)
  await narrationWebScreenshot(page, '06-revoked-generate-blocked.png')
  await restoreModelAndCheckReady(page, services)
  await narrationWebScreenshot(page, '07-ready-check.png')
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('只读角色可查看授权模型与任务但不能编辑或发起生成，且不泄露密钥', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services, services.viewerEmail)
  await verifyViewerReadonly(page, services, traffic)
  await narrationWebScreenshot(page, '08-viewer-readonly.png')
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('旧账户缺币种时不标人民币，金额与计数单位隔离', async ({ page }) => {
  await page.route('**/jm/models*', async (route) => {
    const response = await route.fetch()
    const body = (await response.json()) as { budget: { accounts: Record<string, unknown>[] } }
    const fee = body.budget.accounts.find((a) => a.unit === 'provider_fee_micros')!
    expect(fee.limit_amount_cny).toEqual({ currency: 'CNY', amount: '5.000000' })
    for (const key of Object.keys(fee)) if (key.endsWith('_cny')) delete fee[key]
    await route.fulfill({ response, json: body })
  })
  const { blocked, writes } = await openDraftPage(page)
  const budget = page.getByTestId('narration-budget')
  const row = budget.locator('[data-testid="narration-budget-account"][data-unit="provider_fee_micros"]')
  await expect(row.locator('strong')).toHaveText('供应商费用（币种待核对）')
  await expect(row.locator('span')).toHaveText([
    '可用 待核对',
    '总额 待核对',
    '已结算 待核对',
    '预留 待核对',
    '冲正 待核对',
  ])
  await expect(budget.getByTestId('narration-budget-unknown-limit')).toHaveText('待核对')
  await expect(budget.getByTestId('narration-budget-limit')).toHaveText('120,000')
  await expect(budget).not.toContainText(/微元|人民币|5,000,000|5\.000000 元/u)
  expect(blocked).toEqual([])
  expect(writes).toEqual([])
})

test('标签页恢复旧稿文案，缺币种时不填默认金额、不提交任务', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await loginNarration(page, services)
  const home =
    services.webBase +
    '/workbench/jm?workspaceId=' +
    services.workspaceId +
    '&projectId=' +
    services.projectId
  await page.goto(home)
  const script = page.getByTestId('narration-task-script')
  await script.fill('旧标签页暂存的文案')
  await page.getByTestId('narration-task-name').fill('旧稿')
  page.on('dialog', (d) => d.accept())
  await page.goto(services.webBase + '/workbench')
  await page.evaluate(() => {
    const key = Object.keys(sessionStorage).find((k) => k.startsWith('jm-new:') && k.endsWith(':picker'))
    if (!key) throw new Error('没有新稿')
    const saved = JSON.parse(sessionStorage.getItem(key)!) as { active: { form: Record<string, unknown> } }
    delete saved.active.form.budgetCny
    saved.active.form.budget = '731'
    sessionStorage.setItem(key, JSON.stringify(saved))
  })
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/jm/tasks')) writes.push(r.url())
  })
  await page.goto(home)
  await expect(script).toHaveValue('旧标签页暂存的文案')
  await expect(page.getByRole('button', { name: /^API 预算 (100|731) 元$/u })).toHaveCount(0)
  await expect(page.getByTestId('narration-task-budget')).toHaveValue('')
  await expect(page.getByRole('button', { name: 'API 预算待填写', exact: true })).toBeVisible()
  await page.getByTestId('narration-task-save').click()
  await expect(page.getByTestId('narration-form-error')).toHaveText(
    '人民币预算须大于 0，最多 6 位小数，且不超过 9007199254.740991 元',
  )
  await page.screenshot({ path: test.info().outputPath('legacy-draft.png'), animations: 'disabled' })
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})
