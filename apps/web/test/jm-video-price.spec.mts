import { writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { singlePortrait } from '../../api/test/support/jm-008-synthetic-portrait.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import { extractTailFrameForSecondSegment } from './support/jm-010-generation-web-steps.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { configureSegmentReviewBudgets, createLibrary } from './support/jm-001-narration-web-fixtures.mts'
import {
  createGenerationTaskViaApi,
  generationPath,
  getSegmentReviewsViaApi,
  WEB_GEN_PROFILE,
  openGenerationTask,
  seedTourProgressProfile,
  type GenerationEnvelope,
  getBudgetViaApi,
  getTaskViaApi,
  ownerApi,
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  WEB_GEN_ASYNC_PROFILE,
  WEB_GEN_SEGMENT_1,
  WEB_GEN_SEGMENT_2,
} from './support/jm-010-generation-web-flow.mts'
import { submitOperationCount } from './support/jm-011-remake-web-flow.mts'
import type { Bill } from './support/jm-cny-gateway.mts'

function saveEvidence(name: string, value: unknown) {
  return writeFile(test.info().outputPath(name + '.json'), JSON.stringify(value, null, 2))
}

let services: NarrationWebServices
const bill: Bill = { unknown: true, confirmed: false, submitted: [], priceVersion: 'jm-web-v1' }
test.beforeAll(async () => {
  services = await startNarrationWebServices({
    screenshotDir: test.info().outputPath('jm'),
    label: 'MP-VIDEO-PRICE JM',
    bill,
    batch: 'jmvideo',
    media: true,
  })
  bill.orderKey = (subject) => services.simulator.invocation(services.namespace, subject)?.idempotencyKey
  seedGenerationWebProfiles(services)
  await seedGenerationWebUsage(services, { limit: 100_000_000, ratePerSecond: 500_000 })
  await configureSegmentReviewBudgets(services)
})
test.afterAll(async () => {
  await services?.close()
})

function create(name: string, profileKey: string) {
  return createGenerationTaskViaApi(services, {
    name,
    profileKey,
    budgetCny: '100',
    segments: [
      { text: WEB_GEN_SEGMENT_1, duration: 5 },
      { text: WEB_GEN_SEGMENT_2, duration: 6 },
    ],
  })
}

async function openPricing(page: Page, id: string) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  await openGenerationTask(page, services, id)
  return blocked
}

async function post(id: string, action: string, body: unknown) {
  const r = await ownerApi(services, 'POST', generationPath(services, id, '/' + action), body)
  expect(r.status, r.text).toBe(200)
  return r.body
}

async function verifyLateBill(id: string, usageId: string, refresh: () => Promise<unknown>) {
  const read = () => getBudgetViaApi(services, id)
  expect(await read()).toMatchObject({
    actual_spent_total: 0,
    reserved_total: 0,
    requests: [{ status: 'review_required', reservation_id: null }],
  })
  bill.confirmed = true
  for (const [refund, net] of [
    [null, 3250000],
    ['1.000000', 2250000],
    ['2.000000', 1250000],
  ] as const) {
    bill.refund = refund
    await Promise.all([refresh(), refresh()])
    expect(await read()).toMatchObject({
      actual_spent_total: net,
      reserved_total: 0,
      requests: [{ status: 'settled', usage_id: usageId }],
    })
  }
  await refresh()
  const budget = await read()
  expect(budget).toMatchObject({
    actual_spent_total: 1250000,
    reconciliation: { balanced: true },
    requests: [{ settled_amount: 3250000, reversed_amount: 2000000, reservation_id: null }],
  })
  await saveEvidence('ledger', {
    requests: budget.requests,
    entries: budget.ledger_entries,
    net: budget.actual_spent_total,
  })
  const entries = budget.ledger_entries.filter((e) => e.kind !== 'review')
  expect(entries).toMatchObject([
    { kind: 'settle', settled_delta: 3250000, reserved_delta: 0 },
    { kind: 'reversal', reversed_delta: 1000000 },
    { kind: 'reversal', reversed_delta: 1000000 },
  ])
}

for (const terminal of ['cancelled', 'failed']) {
  test('JM-011 缺价原单 ' + terminal + ' 后迟到实扣和累计退款只按增量入账', async ({ page }) => {
    const before = bill.submitted.length
    const submits = submitOperationCount(services)
    bill.unknown = true
    bill.confirmed = false
    bill.refund = null
    delete bill.prices
    const id = await create(terminal, WEB_GEN_ASYNC_PROFILE)
    const request = {
      segmentIndex: 1,
      expectedVersion: (await getTaskViaApi(services, id)).version,
      idempotencyKey: 'jm-' + terminal,
    }
    const first = await post(id, 'submit', request)
    const attempt = first.attempt as { attemptId: string; invocationId: string; status: string }
    expect(attempt.status).toBe('pending')
    expect(await post(id, 'submit', request)).toMatchObject({
      replayed: true,
      attempt: { attemptId: attempt.attemptId },
    })
    const invocation = services.simulator.invocation(services.namespace, attempt.invocationId)!
    const refresh = () => post(id, 'refresh', { attemptId: attempt.attemptId })
    services.simulator.setUsageOverride(invocation.usageId, { state: 'unknown' })
    if (terminal === 'failed')
      Object.assign(invocation, {
        status: 'failed',
        error: { code: 'MODEL_GENERATION_OUTPUT_INVALID', retryable: false },
        completedAt: new Date().toISOString(),
      })
    const done = terminal === 'failed' ? await refresh() : await post(id, 'stop', { reason: '合成停止' })
    expect(done).toMatchObject({ attempt: { status: terminal } })
    const blocked = await openPricing(page, id)
    const row = page.getByTestId('jm-price-1')
    await expect(row).toContainText('费用未知，可能超出预算')
    await row.screenshot({ path: test.info().outputPath('pending.png') })
    await verifyLateBill(id, invocation.usageId, refresh)
    await page.reload()
    await openGenerationTask(page, services, id)
    await expect(row).toContainText('供应商实扣 3.250000 元')
    await expect(row).toContainText('账本净额 1.250000 元')
    await row.screenshot({ path: test.info().outputPath('refund.png') })
    expect(blocked).toEqual([])
    expect(submitOperationCount(services) - submits).toBe(1)
    expect(bill.submitted.length - before).toBe(1)
  })
}

test('JM-010 带看 480p 无报价受理后丢回执，按原键找回且重放不再送单', async () => {
  bill.unknown = true
  bill.confirmed = true
  bill.refund = null
  delete bill.prices
  seedTourProgressProfile(services)
  const tourLibrary = await createLibrary(services.apiBase, services.ownerCookie, services.workspaceId, {
    name: '合成带看人物',
    validUntil: null,
    tourPortrait: singlePortrait(),
  })
  const id = await createGenerationTaskViaApi(services, {
    tourLibrary,
    name: '带看原单',
    budgetCny: '100',
    profileKey: 'tour-progress-async',
    segments: [{ text: '我们从生产区走向包装区。', duration: 5 }],
  })
  const request = {
    segmentIndex: 1,
    expectedVersion: (await getTaskViaApi(services, id)).version,
    idempotencyKey: 'jm-tour-lost',
  }
  const before = submitOperationCount(services)
  const lookups = () =>
    services.simulator.requests.filter(
      (r) => r.method === 'GET' && r.path.includes('/v1/models/invocations/lookup'),
    ).length
  const original = lookups()
  services.simulator.loseNextResponseAfterCommit()
  const first = await post(id, 'submit', request)
  const attempt = first.attempt as { attemptId: string; invocationId: string; status: string }
  expect(attempt).toMatchObject({
    resolution: '480p',
    price_source: 'unknown',
    invocationId: expect.any(String),
  })
  expect(lookups()).toBeGreaterThan(original)
  await saveEvidence('lookup', {
    attemptId: attempt.attemptId,
    invocationId: attempt.invocationId,
    lookups: lookups() - original,
    submissions: submitOperationCount(services) - before,
  })
  expect(await post(id, 'submit', request)).toMatchObject({
    replayed: true,
    attempt: { attemptId: attempt.attemptId, invocationId: attempt.invocationId },
  })
  if (attempt.status !== 'succeeded')
    expect(await post(id, 'refresh', { attemptId: attempt.attemptId })).toMatchObject({
      attempt: { status: 'succeeded', invocationId: attempt.invocationId },
    })
  expect(submitOperationCount(services) - before).toBe(1)
  expect(await getBudgetViaApi(services, id)).toMatchObject({
    reserved_total: 0,
    actual_spent_total: 3250000,
    requests: [{ reservation_id: null, status: 'settled', resolution: '480p' }],
    reconciliation: { balanced: true },
  })
})

const rates = {
  admin: { source: 'admin', estimate: '5.000000', charge: '3.250000', label: '管理员估价 5.000000 元' },
  unknown: { source: 'unknown', estimate: null, charge: '3.250000', label: '费用未知，可能超出预算' },
  paid: {
    source: 'provider',
    estimate: '2.500000',
    charge: '2.000000',
    label: '渠道报价 · 预计 2.500000 元',
  },
  provider: {
    source: 'provider',
    estimate: '0.000000',
    charge: '0.000000',
    label: '渠道报价 · 预计 0.000000 元',
  },
} as const
async function verifyMixedBudget(id: string, first: keyof typeof rates, second: keyof typeof rates) {
  const budget = await getBudgetViaApi(services, id)
  expect(budget).toMatchObject({
    actual_spent_total: second === 'provider' ? 3250000 : 9750000,
    reserved_total: 0,
    reconciliation: { balanced: true },
  })
  expect(budget.requests.map((r) => r.segment_index).sort((a, b) => a - b)).toEqual([1, 2, 2])
  await saveEvidence('ledger', {
    requests: budget.requests,
    entries: budget.ledger_entries,
    net: budget.actual_spent_total,
  })
  const holds = budget.ledger_entries.filter((entry) => entry.kind === 'reserve')
  expect(holds.map((entry) => entry.reserved_delta)).toEqual(first === 'admin' ? [5000000] : [0, 0])
  for (const request of budget.requests) {
    const rate = rates[request.segment_index === 1 ? first : second]
    expect(request).toMatchObject({
      price_source: rate.source,
      reservation_id: rate.source === 'unknown' ? null : expect.any(String),
      settled_amount: rate.source === 'provider' ? 0 : 3250000,
      price_version: 'jm-web-v1',
      estimated_amount_cny: rate.estimate === null ? null : { amount: rate.estimate },
      charged_cny: { amount: rate.charge },
      status: 'settled',
    })
  }
}
async function checkPrice(page: Page, index: number, source: keyof typeof rates) {
  const row = page.getByTestId('jm-price-' + index)
  await expect(row).toContainText(rates[source].label)
  await row.screenshot({ path: test.info().outputPath('price-' + index + '-' + source + '.png') })
}

async function send(page: Page, name: string, action: string, version = 'jm-web-v1') {
  const response = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/generation/' + action),
  )
  await page.getByTestId('narration-' + name).click()
  const r = await response
  expect(r.status(), await r.text()).toBe(200)
  const data = (await r.json()) as GenerationEnvelope
  expect(data.attempt).toMatchObject({ status: 'succeeded', price_version: version })
  return data.attempt!
}

for (const [first, second] of [
  ['admin', 'unknown'],
  ['unknown', 'provider'],
] as const) {
  test('JM-009/010/012 两段混价与单段重做 ' + first + '→' + second, async ({ page }, info) => {
    const before = bill.submitted.length
    bill.unknown = false
    bill.refund = null
    bill.confirmed = true
    bill.prices = { '720p': rates[first], '480p': rates[second] }
    const id = await create('混价' + first, WEB_GEN_PROFILE)
    const blocked = await openPricing(page, id)
    const button = (name: string) => page.getByTestId('narration-' + name)
    await checkPrice(page, 1, first)
    const one = await send(page, 'generation-submit-1', 'submit')
    expect(one).toMatchObject({ resolution: '720p', price_source: first })
    await extractTailFrameForSecondSegment(page, services, id, button('generation-panel'), one)
    await checkPrice(page, 2, second)
    const two = await send(page, 'generation-submit-2', 'submit')
    expect(two).toMatchObject({ resolution: '480p', price_source: second })
    const read = async () => (await getSegmentReviewsViaApi(services, id)).segments
    const old = await read()
    await clickAndAwait(page, button('generation-remake-preview-2'), 'GET', '/generation/remake-preview', 200)
    await expect(button('remake-cost-2')).toContainText(
      second === 'unknown' ? '费用未知，可能超出预算' : '0.000000 元',
    )
    await expect(button('remake-cost-2')).toHaveAttribute(
      'data-additional-amount',
      second === 'unknown' ? '' : '0',
    )
    await button('remake-preview-2').screenshot({ path: info.outputPath('preview.png') })
    expect(bill.submitted.length - before).toBe(2)
    const remake = await send(page, 'remake-confirm-2', 'remake')
    expect(remake).toMatchObject({ resolution: '480p', price_source: second, versionNumber: 2 })
    await page.reload()
    await openGenerationTask(page, services, id)
    const current = await read()
    expect(old[0]?.versions[0]?.sha256).toMatch(/^[0-9a-f]{64}$/u)
    expect(old[1]?.versions[0]?.sha256).toMatch(/^[0-9a-f]{64}$/u)
    expect(current[0]).toEqual(old[0])
    expect(current[1]?.activeVersionId).toBe(remake.versionId)
    expect(current[1]?.versions).toHaveLength(2)
    const previous = old[1]!.versions[0]!
    expect(previous.isActive).toBe(true)
    expect(remake.versionId).not.toBe(previous.versionId)
    expect(current[1]?.versions).toContainEqual({
      ...previous,
      isActive: false,
      updatedAt: expect.any(String),
    })
    await saveEvidence('versions', { old, current })
    expect(new Set(bill.submitted.slice(before)).size).toBe(3)
    expect(bill.submitted.length - before).toBe(3)
    await verifyMixedBudget(id, first, second)
    expect(blocked).toEqual([])
  })
}

test('MP-VIDEO-PRICE JM 分段预览后换价必须重新确认', async ({ page }) => {
  bill.prices = { '720p': rates.unknown, '480p': rates.provider }
  const id = await create('变价拒绝', WEB_GEN_PROFILE)
  const blocked = await openPricing(page, id)
  await checkPrice(page, 1, 'unknown')
  const before = bill.submitted.length
  try {
    bill.quoteVersion = 'jm-web-v2'
    bill.prices['720p'] = rates.paid
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/generation/submit') && r.request().method() === 'POST',
    )
    await page.getByTestId('narration-generation-submit-1').click()
    const result = await response
    expect(result.status(), await result.text()).toBe(409)
    expect(await result.json()).toMatchObject({ code: 'JM_BUDGET_REQUEST_CONFLICT' })
    await expect(page.getByText(/价格已变化，请刷新/).first()).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('changed.png'), fullPage: true })
    expect(bill.submitted).toHaveLength(before)
    expect(await getBudgetViaApi(services, id)).toMatchObject({ reserved_total: 0, requests: [] })
    await page.reload()
    await openGenerationTask(page, services, id)
    await checkPrice(page, 1, 'paid')
    bill.priceVersion = 'jm-web-v2'
    bill.confirmed = true
    bill.refund = null
    await send(page, 'generation-submit-1', 'submit', 'jm-web-v2')
    expect(bill.submitted).toHaveLength(before + 1)
    await page.reload()
    await openGenerationTask(page, services, id)
    const row = page.getByTestId('jm-price-1')
    await expect(row).toContainText('供应商实扣 2.000000 元')
    await row.screenshot({ path: test.info().outputPath('accepted.png') })
    expect(blocked).toEqual([])
  } finally {
    bill.priceVersion = 'jm-web-v1'
    delete bill.quoteVersion
  }
})
