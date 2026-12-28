import { unpricedVideo } from './support/jm-video-price.mts'
import { asRecord } from '../lib/identity-client.ts'
import { captureDrawer } from './support/jm-009-budget-checks.mts'
import {
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  getBudgetViaApi,
  createGenerationTaskViaApi,
  openGenerationTask,
  WEB_GEN_PROFILE,
} from './support/jm-010-generation-web-flow.mts'

import { decimalFromMicros } from '../lib/cny.ts'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

const bill = { unknown: false, confirmed: false, submitted: [] as string[], priceVersion: 'jm-web-v1' }
let services: NarrationWebServices
test.beforeAll(async () => {
  services = await startNarrationWebServices({
    screenshotDir: test.info().outputPath('cny'),
    label: 'JM-CNY',
    bill,
    batch: 'jmcny',
    media: true,
  })
  seedGenerationWebProfiles(services)
  await seedGenerationWebUsage(services, { limit: 100_000_000, ratePerSecond: 500_000 })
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

test('JM-CNY 元原文输入、最小金额与重开，网页积分独立', async ({ page }) => {
  const blocked = await open(page)
  const field = (id: string) => page.getByTestId('narration-' + id)
  await field('task-new').click()
  await expect(field('task-budget')).toHaveAccessibleName(/人民币.*元/)
  await field('task-name').fill('海风人民币')
  await field('task-script').fill('海风吹过。')
  const writes: unknown[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/jm/tasks')) writes.push(r.postDataJSON())
  })
  for (const value of ['', '1.0000000000000001', '0', '1e2']) {
    await field('task-budget').fill(value)
    await field('task-save').click()
    await expect(field('form-error')).toContainText('预算')
    await expect(field('task-version')).toHaveText('未保存')
    expect(writes).toEqual([])
  }
  await field('task-budget').fill('100')
  await field('task-save').click()
  await expect(field('task-version')).toHaveText('v1')
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatchObject({
    budget_cny: { currency: 'CNY', amount: '100.000000' },
    credit_budget: 600,
  })
  expect(writes[0]).not.toHaveProperty('budget')
  await expect(field('budget-cap-input')).toHaveValue('100')
  await field('budget-cap-input').fill('1.0000000000000001')
  await field('budget-cap-save').click()
  await expect(field('task-version')).toHaveText('v1')
  await field('budget-cap-input').fill('3.2568')
  await field('budget-cap-save').click()
  await expect(field('task-version')).toHaveText('v2')
  await expect(field('task-budget')).toHaveValue('3.2568')
  await field('task-budget').fill('0.000001')
  await field('task-save').click()
  await expect(field('task-version')).toHaveText('v3')
  await page.reload()
  await field('task-item').filter({ hasText: '海风人民币' }).click()
  await expect(field('budget-cap-input')).toHaveValue('0.000001')
  await expect(field('task-credit-budget')).toHaveValue('600')
  await expect(field('page')).not.toContainText('微元')
  expect(blocked).toEqual([])
})

function checkedRecord(value: unknown) {
  const record = asRecord(value)
  if (!record) throw new Error('合成回执缺少对象')
  return record
}
function amountFromInt(n: number) {
  return amount(decimalFromMicros(BigInt(n)))
}
const amount = (value: string) => ({ currency: 'CNY', amount: value })
type Stage = 'pending' | 'confirmed' | 'zero' | 'conflict'
async function fixture(page: Page, id: string) {
  let stage: Stage = 'pending'
  await page.route('**/jm/tasks/' + id + '/budget', async (route) => {
    const response = await route.fetch()
    const json = checkedRecord(await response.json())
    const b = checkedRecord(json.budget)
    const pending = stage === 'pending' || stage === 'conflict'
    const reserved = pending ? 5000000 : 0
    Object.assign(checkedRecord(b.reconciliation), { entry_count: pending ? 1 : 2 })
    b.estimated_remaining = 0
    b.estimated_remaining_cny = amountFromInt(0)
    const paid = stage === 'confirmed' ? 3250000 : 0
    const available = 100_000_000 - reserved - paid
    fillAccount(b, available, reserved, paid)
    const held = amountFromInt(reserved)
    const net = amountFromInt(paid)
    Object.assign(b, {
      estimated_total: 5000000,
      estimated_total_cny: amount('5.000000'),
      reserved_total: reserved,
      reserved_total_cny: held,
      actual_spent_total: paid,
      actual_spent_total_cny: net,
      available_amount: available,
      available_amount_cny: amountFromInt(available),
      shortfall: 0,
      shortfall_cny: amountFromInt(0),
      paused: pending,
      credit_plan: {
        limit: 600,
        committed: 0,
        remaining_estimate: 0,
        shortfall: 0,
        rows: [{ index: 1, estimated: 100, remaining: 0 }],
      },
    })
    if (!Array.isArray(b.rows)) throw new Error('缺少分段报价')
    Object.assign(checkedRecord(b.rows[0]), {
      state: pending ? 'review_required' : 'settled',
      pause_reason: pending ? 'REVIEW_REQUIRED' : null,
      can_reserve: false,
      estimated_amount: 5000000,
      estimated_amount_cny: amount('5.000000'),
      reserved_amount: reserved,
      reserved_amount_cny: held,
      actual_spent_amount: paid,
      actual_spent_amount_cny: net,
      calculated_cny: amount('3.250000'),
      charged_cny: stage === 'pending' ? null : net,
      cost_state: pending ? stage : 'confirmed',
      price_version: 'v2',
    })
    await route.fulfill({ response, json })
  })
  return (next: Stage) => {
    stage = next
  }
}

test('JM-CNY 合成回执区分计算、实扣、冲突与零，网页规划不派单', async ({ page }) => {
  const id = await createGenerationTaskViaApi(services, {
    name: '合成对账',
    budgetCny: '100',
    profileKey: WEB_GEN_PROFILE,
    segments: [{ text: '海风轻轻吹过。', duration: 5 }],
  })
  const blocked = await open(page)
  const stage = await fixture(page, id)
  await openGenerationTask(page, services, id)
  const row = page.getByTestId('narration-budget-row-1')
  const available = page.getByTestId('narration-task-available')
  const submit = page.getByTestId('narration-generation-submit-1')
  await expect(submit).toBeDisabled()
  await expect(page.getByTestId('jm-price-1')).toContainText('供应商实扣 未知')
  await expect(row).toContainText('计算费用 3.250000 元')
  await expect(row).toContainText('预留 5.000000 元')
  await expect(row).toContainText('待对账')
  await expect(available).toContainText('95.000000 元')
  await page.getByRole('button', { name: /API 预算/ }).click()
  await expect(page.getByTestId('narration-budget-cap-input')).toHaveValue('100')
  await captureDrawer(page, 'pending')
  await captureRow(page, 'pending')
  await page.getByRole('button', { name: '网页积分规划' }).click()
  const plan = page.getByTestId('narration-credit-plan')
  await expect(plan).toContainText('600 积分')
  await expect(plan).toContainText('100 积分')
  await expect(plan).toContainText('已占用 0 积分')
  await expect(plan).toContainText('单独登录')
  await expect(plan).not.toContainText('元')
  await page.getByRole('button', { name: 'API 人民币', exact: true }).click()
  for (const next of ['conflict', 'zero', 'confirmed', 'confirmed'] as const) {
    stage(next)
    const refresh = page.getByTestId('narration-budget-refresh')
    await refresh.click()
    await expect(refresh).toBeEnabled()
    await expect(row).toContainText(
      next === 'conflict' ? '费用冲突' : '供应商实扣 ' + (next === 'zero' ? '0.000000' : '3.250000') + ' 元',
    )
    await expect(available).toContainText(
      next === 'conflict' ? '95.000000' : next === 'zero' ? '100.000000' : '96.750000',
    )
    await expect(submit).toBeDisabled()
  }
  await expect(page.getByTestId('narration-budget-panel')).toContainText('账户可用 96.750000 元')
  await captureDrawer(page, 'confirmed')
  await captureRow(page, 'confirmed')
  await expect(page.getByTestId('narration-page')).not.toContainText('微元')
  expect(services.simulator.operations).toHaveLength(0)
  expect(blocked).toEqual([])
})
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'wait' })
})

async function captureRow(page: Page, label: string) {
  const row = page.getByTestId('narration-budget-row-1')
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.screenshot({
      path: test.info().outputPath(label + '-row-' + colorScheme + '.png'),
      animations: 'disabled',
    })
  }
}

test('JM-CNY 分段 5 和 3 元，5.01 元限额按段准入，取消恢复可用且无派单', async ({ page }) => {
  const id = await createGenerationTaskViaApi(services, {
    name: '逐段核价',
    budgetCny: '100',
    profileKey: WEB_GEN_PROFILE,
    segments: [
      { text: '海风吹过树梢。', duration: 10 },
      { text: '阳光洒在海面。', duration: 6 },
    ],
  })
  const blocked = await open(page)
  await openGenerationTask(page, services, id)
  const field = (suffix: string) => page.getByTestId('narration-budget-' + suffix)
  const available = page.getByTestId('narration-task-available')
  await expect(field('cap-input')).toBeEnabled()
  await field('cap-input').fill('5.01')
  const saved = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/budget'))
  await clickAndAwait(page, field('cap-save'), 'PUT', '/budget', 200)
  expect((await saved).postDataJSON()).toMatchObject({ budget_cny: amount('5.010000') })
  await expect(field('row-1')).toContainText('预计 5.000000 元')
  await expect(field('row-2')).toContainText('预计 3.000000 元')
  await expect(page.getByTestId('narration-generation-submit-1')).toBeEnabled()
  await expect(field('reserve-2')).toBeEnabled()
  await verifyRevocation(page)
  await clickAndAwait(page, field('reserve-1'), 'POST', '/budget/reserve', 200)
  await expect(field('reserve-1')).toBeDisabled()
  await expect(field('reserve-2')).toBeDisabled()
  await expect(available).toContainText('0.010000 元')
  await expect(field('row-2')).toContainText('预算不足')
  expect(await getBudgetViaApi(services, id)).toMatchObject({
    reserved_total: 5_000_000,
    actual_spent_total: 0,
    account: { available_amount: 95_000_000 },
  })
  await page.getByRole('button', { name: /API 预算/ }).click()
  await captureDrawer(page, 'held')
  await clickAndAwait(page, page.getByRole('button', { name: '取消释放' }), 'POST', '/release', 200)
  await expect(field('reserve-2')).toBeEnabled()
  await expect(available).toContainText('5.010000 元')
  expect(await getBudgetViaApi(services, id)).toMatchObject({
    reserved_total: 0,
    actual_spent_total: 0,
    account: { available_amount: 100_000_000 },
  })
  expect(services.simulator.operations).toHaveLength(0)
  expect(blocked).toEqual([])
})

async function verifyRevocation(page: Page) {
  const submit = page.getByTestId('narration-generation-submit-1')
  const reserve = page.getByTestId('narration-budget-reserve-1')
  const row = page.getByTestId('narration-budget-row-1')
  const refresh = page.getByTestId('narration-models-refresh')
  services.simulator.setAuthorization(services.namespace, WEB_GEN_PROFILE, 'revoked', null)
  try {
    await refresh.click()
    await expect(page.getByTestId('narration-selected-model-warning')).toContainText('已撤销')
    await expect(submit).toBeDisabled()
    await expect(page.getByTestId('jm-price-1')).not.toContainText('5.000000 元')
    await expect(reserve).toBeDisabled()
    await expect(row).not.toContainText('预计 5.000000 元')
  } finally {
    services.simulator.setAuthorization(services.namespace, WEB_GEN_PROFILE, 'active', null)
  }
  await refresh.click()
  await expect(submit).toBeEnabled()
  await expect(reserve).toBeEnabled()
}

test('JM-CNY 浏览器生成、重开查单与确认实扣共用一笔预留', async ({ page }) => {
  const id = await createGenerationTaskViaApi(services, {
    name: '海岸实扣',
    budgetCny: '100',
    profileKey: WEB_GEN_PROFILE,
    segments: [{ text: '海浪在阳光下闪耀。', duration: 10 }],
  })
  const blocked = await open(page)
  await openGenerationTask(page, services, id)
  const row = page.getByTestId('narration-budget-row-1')
  const available = page.getByTestId('narration-task-available')
  const submit = page.getByTestId('narration-generation-submit-1')
  await expect(submit).toBeEnabled()
  await clickAndAwait(page, submit, 'POST', '/generation/submit', 200)
  await expect(row).toContainText('计算费用 3.250000 元')
  await expect(row).toContainText('供应商实扣 未知')
  await expect(available).toContainText('95.000000 元')
  await expectPending(page)
  await page.reload()
  await openGenerationTask(page, services, id)
  await expect(available).toContainText('95.000000 元')
  await expectPending(page)
  expect(await getBudgetViaApi(services, id)).toMatchObject({
    reserved_total: 5_000_000,
    actual_spent_total: 0,
    requests: [{ status: 'review_required' }],
  })
  await captureBill(page, 'pending')
  bill.confirmed = true
  bill.priceVersion = 'different'
  const refresh = page.getByTestId('narration-generation-refresh-1')
  await clickAndAwait(page, refresh, 'POST', '/generation/refresh', 200)
  expect(await getBudgetViaApi(services, id)).toMatchObject({
    reserved_total: 5_000_000,
    actual_spent_total: 0,
  })
  await expect(refresh).toBeEnabled()
  await expect(available).toContainText('95.000000 元')
  await expect(row).toContainText('供应商实扣 未知')
  bill.priceVersion = 'jm-web-v1'
  await clickAndAwait(page, refresh, 'POST', '/generation/refresh', 200)
  await expect(available).toContainText('96.750000 元')
  await expect(row).toContainText('供应商实扣 3.250000 元')
  await page.reload()
  await openGenerationTask(page, services, id)
  await expect(available).toContainText('96.750000 元')
  expect(await getBudgetViaApi(services, id)).toMatchObject({
    reserved_total: 0,
    actual_spent_total: 3_250_000,
    account: { available_amount: 96_750_000 },
    requests: [{ status: 'settled' }],
  })
  expect(bill.submitted).toHaveLength(1)
  await captureBill(page, 'confirmed')
  await verifyRemake(page, id)
  expect(blocked).toEqual([])
})

async function captureBill(page: Page, name: string) {
  await page.getByRole('button', { name: /API 预算/ }).click()
  await page.setViewportSize({ width: 360, height: 880 })
  await captureRow(page, name)
  await page.keyboard.press('Escape')
}

function fillAccount(b: Record<string, unknown>, available: number, reserved: number, paid: number) {
  Object.assign(checkedRecord(b.account), {
    available_amount: available,
    available_amount_cny: amountFromInt(available),
    reserved_amount: reserved,
    settled_amount: paid,
  })
}

async function verifyRemake(page: Page, id: string) {
  await clickAndAwait(
    page,
    page.getByTestId('narration-generation-remake-preview-1'),
    'GET',
    '/generation/remake-preview',
    200,
  )
  await expect(page.getByTestId('narration-remake-cost-1')).toContainText('5.000000 元')
  await expect(page.getByTestId('narration-remake-budget-1')).toContainText('重做后剩余 91.750000 元')
  await expect(page.getByTestId('narration-page')).not.toContainText('微元')
  expect(bill.submitted).toHaveLength(1)
  await clickAndAwait(page, page.getByTestId('narration-remake-confirm-1'), 'POST', '/generation/remake', 200)
  await expect(page.getByTestId('narration-task-available')).toContainText('93.500000 元')
  expect(await getBudgetViaApi(services, id)).toMatchObject({
    reserved_total: 0,
    actual_spent_total: 6_500_000,
    requests: [{ status: 'settled' }, { status: 'settled' }],
  })
  expect(new Set(bill.submitted).size).toBe(2)
  expect(bill.submitted).toHaveLength(2)
}

async function expectPending(page: Page) {
  await expect(page.getByTestId('narration-generation-submit-1')).toHaveCount(0)
  await expect(page.getByTestId('narration-generation-replace-1')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-refresh-1')).toBeEnabled()
}

test('MP-VIDEO-PRICE 原单无价明确提醒，重开查实扣与重做不代发', async ({ page }, info) => {
  await unpricedVideo(page, info, { bill, services, open, expectPending })
})
