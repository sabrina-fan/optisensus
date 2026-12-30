import { singlePortrait } from '../../api/test/support/jm-008-synthetic-portrait.mts'
import { setSegmentReviewScenario } from './support/jm-013-segment-review-web-flow.mts'

import { syntheticPng } from '../../api/test/support/jm-006-http-fixtures.mts'
import { expect, test, type Page } from '@playwright/test'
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
  WEB_GEN_PROFILE,
  openGenerationTask,
  type GenerationEnvelope,
  getBudgetViaApi,
  getTaskViaApi,
  ownerApi,
  seedGenerationWebProfiles,
  seedGeneratedArtifact,
  seedGenerationWebUsage,
  seedTourProgressProfile,
  reloadAndOpenGenerationTask,
  WEB_GEN_SEGMENT_1,
  WEB_GEN_SEGMENT_2,
} from './support/jm-010-generation-web-flow.mts'
import type { Bill } from './support/jm-cny-gateway.mts'

const bill: Bill = { unknown: true, confirmed: true, submitted: [], priceVersion: 'jm-web-v1' }
let services: NarrationWebServices
test.beforeAll(async () => {
  const env = process.env
  const previous = env.OPTISENSUS_MODEL_METER_ONLY
  env.OPTISENSUS_MODEL_METER_ONLY = 'true'
  try {
    services = await startNarrationWebServices({
      screenshotDir: test.info().outputPath('jm'),
      label: 'JM 仅计量',
      bill,
      batch: 'jmmeter',
      media: true,
      partSizeBytes: 1024 * 1024,
    })
  } finally {
    if (previous === undefined) delete env.OPTISENSUS_MODEL_METER_ONLY
    else env.OPTISENSUS_MODEL_METER_ONLY = previous
  }
  bill.orderKey = (subject) => services.simulator.invocation(services.namespace, subject)?.idempotencyKey
  seedGenerationWebProfiles(services)
  await configureSegmentReviewBudgets(services)
})
test.afterAll(async () => {
  await services?.close()
})

async function generate(page: Page, button: string, action: string, id?: string) {
  const response = await clickAndAwait(
    page,
    page.getByTestId('narration-' + button),
    'POST',
    '/generation/' + action,
    200,
  )
  let data = (await response.json()) as GenerationEnvelope
  if (id && data.attempt?.status === 'pending') {
    const fresh = await ownerApi(services, 'POST', generationPath(services, id, '/refresh'), {
      attemptId: data.attempt.attemptId,
    })
    expect(fresh.status).toBe(200)
    data = fresh.body as unknown as GenerationEnvelope
    await reloadAndOpenGenerationTask(page, services, id)
  }
  expect(data.attempt).toMatchObject({ status: 'succeeded', price_version: bill.priceVersion })
  return data.attempt!
}

async function checkRejectedSubmissions(id: string) {
  const denied = await ownerApi(services, 'POST', generationPath(services, id, '/submit'), {
    expectedVersion: (await getTaskViaApi(services, id)).version,
    segmentIndex: 1,
    idempotencyKey: 'stale-quote',
    expectedPriceVersion: 'obsolete',
  })
  expect(denied.status).toBe(409)
  expect(denied.body.code).toBe('JM_BUDGET_REQUEST_CONFLICT')
  services.simulator.setAuthorization(services.namespace, WEB_GEN_PROFILE, 'revoked', null)
  const revoked = await ownerApi(services, 'POST', generationPath(services, id, '/submit'), {
    expectedVersion: (await getTaskViaApi(services, id)).version,
    segmentIndex: 1,
    idempotencyKey: 'revoked',
    expectedPriceVersion: bill.priceVersion,
  })
  expect(revoked.status).toBe(403)
  expect(revoked.body.code).toBe('JM_AUTHORIZATION_REVOKED')
  services.simulator.setAuthorization(services.namespace, WEB_GEN_PROFILE, 'active', null)
}

test('JM-009/010 仅计量先说明缺少素材与撤权，刷新和重开均不派单', async ({ page }) => {
  const base = `/v1/workbench/workspaces/${services.workspaceId}/workbenches/jm/projects/${services.projectId}/jm/tasks`
  const created = await ownerApi(services, 'POST', base, {
    kind: 'narration',
    name: '缺少授权素材',
    script: WEB_GEN_SEGMENT_1,
    budget_cny: { amount: '1.000000', currency: 'CNY' },
    modelProfileKey: WEB_GEN_PROFILE,
    modelParameters: { prompt: '合成默认提示', durationSec: 5 },
    segments: [{ text: WEB_GEN_SEGMENT_1, duration: 5 }],
  })
  expect(created.status).toBe(201)
  const { id } = created.body.task as { id: string }
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  await openGenerationTask(page, services, id)
  await page.getByRole('button', { name: /API 预算/ }).click()
  const row = page.getByTestId('narration-budget-row-1')
  const refresh = page.getByTestId('narration-budget-refresh')
  const check = async (reason: string, message: RegExp) => {
    expect(await getBudgetViaApi(services, id)).toMatchObject({
      meter_only: true,
      rows: [{ pause_reason: reason, can_reserve: false }],
      requests: [],
      ledger_entries: [],
    })
    await expect(row).toBeVisible()
    await row.screenshot({ path: test.info().outputPath(reason + '.png') })
    await expect(row).toContainText(message)
    await expect(page.getByTestId('narration-budget-reserve-1')).toBeDisabled()
    await expect(page.getByTestId('narration-generation-submit-1')).toBeDisabled()
  }
  await check('MATERIAL_REQUIRED', /套用.*人物.*音色/u)
  services.simulator.setAuthorization(services.namespace, WEB_GEN_PROFILE, 'revoked', null)
  try {
    await refresh.click()
    await expect(refresh).toBeEnabled()
    await check('AUTHORIZATION_REVOKED', /授权已撤销.*选择/u)
  } finally {
    services.simulator.setAuthorization(services.namespace, WEB_GEN_PROFILE, 'active', null)
  }
  await reloadAndOpenGenerationTask(page, services, id)
  await page.getByRole('button', { name: /API 预算/ }).click()
  await check('MATERIAL_REQUIRED', /套用.*人物.*音色/u)
  expect(bill.submitted).toEqual([])
  expect(blocked).toEqual([])
})

const preflightCases = [
  ['MODEL_REQUIRED', /选择.*模型/u],
  ['MATERIAL_REQUIRED', /套用.*人物.*音色/u],
  ['MATERIAL_UNAVAILABLE', /素材不可用.*重新套用/u],
  ['AUTHORIZATION_REVOKED', /授权已撤销.*选择/u],
  ['AUTHORIZATION_EXPIRED', /授权已过期.*更新/u],
  ['AUTHORIZATION_DENIED', /授权.*不允许.*更换/u],
  ['MODEL_DISABLED', /停用.*选择/u],
  ['MODEL_UNAVAILABLE', /模型不可用.*刷新模型与预算/u],
  ['MODEL_CONFIG_CHANGED', /配置.*重新保存/u],
  ['MODEL_PARAMETERS_INVALID', /模型参数.*保存/u],
  ['GENERATION_NOT_READY', /检查.*分段.*参考素材/u],
  ['QUOTE_PENDING', /轮到本段.*核价/u],
  ['QUOTE_UNAVAILABLE', /报价.*联系管理员/u],
] as const

test('JM-009/010 无价无账户时分段前置原因优先，保留原单状态', async ({ page }) => {
  const id = await createGenerationTaskViaApi(services, {
    name: '合成前置原因',
    profileKey: WEB_GEN_PROFILE,
    segments: [{ text: WEB_GEN_SEGMENT_1, duration: 5 }],
  })
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  await openGenerationTask(page, services, id)
  const submit = page.getByTestId('narration-generation-submit-1')
  await expect(submit).toBeEnabled()
  await page.getByRole('button', { name: /API 预算/ }).click()
  const row = page.getByTestId('narration-budget-row-1')
  const refresh = page.getByTestId('narration-budget-refresh')
  const source = await ownerApi(
    services,
    'GET',
    generationPath(services, id).replace(/generation$/u, 'budget'),
  )
  const budget = source.body.budget as { rows: Record<string, unknown>[] }
  expect(budget).toMatchObject({ meter_only: true, account: null, rows: [{ price_source: 'unknown' }] })
  const patch = { can_reserve: false, pause_reason: '', state: 'draft' }
  await page.route(services.webBase + '/**/jm/tasks/' + id + '/budget', (route) =>
    route.fulfill({
      json: { ...source.body, budget: { ...budget, rows: [{ ...budget.rows[0], ...patch }] } },
    }),
  )
  const check = async (expected: RegExp) => {
    await refresh.click()
    await expect(refresh).toBeEnabled()
    await expect(row).toContainText(expected)
    await expect(row).not.toContainText(/余额不足|本段暂不可提交/u)
    await expect(submit).toBeDisabled()
    await expect(page.getByTestId('narration-budget-reserve-1')).toBeDisabled()
  }
  for (const [reason, expected] of preflightCases) {
    patch.pause_reason = reason
    await check(expected)
    await expect(page.getByTestId('jm-price-1')).toContainText(expected)
  }
  for (const [state, expected] of [
    ['reserved', /本段已预留/u],
    ['settled', /本段已结算/u],
    ['review_required', /费用待对账/u],
  ] as const) {
    patch.state = state
    await check(expected)
    await expect(row).not.toContainText('联系管理员')
  }
  expect(bill.submitted).toEqual([])
  expect(blocked).toEqual([])
})

test('JM-009/010/012 无账户缺价，超出任务上限后续段和确认重做', async ({ page }) => {
  const id = await createGenerationTaskViaApi(services, {
    name: '合成计量',
    profileKey: WEB_GEN_PROFILE,
    budgetCny: '0.01',
    segments: [
      { text: WEB_GEN_SEGMENT_1, duration: 5 },
      { text: WEB_GEN_SEGMENT_2, duration: 6 },
    ],
  })
  const read = () => getBudgetViaApi(services, id)
  expect(await read()).toMatchObject({
    account: null,
    paused: false,
    rows: [expect.objectContaining({ can_reserve: true, price_source: 'unknown' }), expect.anything()],
  })
  await checkRejectedSubmissions(id)
  expect(bill.submitted).toEqual([])
  expect((await read()).account).toBeNull()
  expect((await read()).requests).toEqual([])
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  await openGenerationTask(page, services, id)
  const button = (key: string) => page.getByTestId('narration-' + key)
  await expect(button('generation-submit-1')).toBeEnabled()
  await page.getByTestId('jm-price-1').screenshot({ path: test.info().outputPath('first.png') })
  const one = await generate(page, 'generation-submit-1', 'submit')
  await extractTailFrameForSecondSegment(page, services, id, button('generation-panel'), one)
  await expect(button('generation-submit-2')).toBeEnabled()
  await generate(page, 'generation-submit-2', 'submit')
  await clickAndAwait(page, button('generation-remake-preview-2'), 'GET', '/generation/remake-preview', 200)
  await expect(button('remake-confirm-2')).toBeEnabled()
  expect(bill.submitted).toHaveLength(2)
  await expect(button('remake-budget-2')).toContainText('仅计量，不限预算')
  await button('remake-preview-2').screenshot({ path: test.info().outputPath('remake.png') })
  await generate(page, 'remake-confirm-2', 'remake')
  expect(await read()).toMatchObject({
    reserved_total: 0,
    account: { limit_amount: 0, settled_amount: 9750000 },
    actual_spent_total: 9750000,
    reconciliation: { balanced: true },
  })
  expect(bill.submitted).toHaveLength(3)
  expect(new Set(bill.submitted).size).toBe(3)
  expect(blocked).toEqual([])
})

async function createMeteredTour() {
  const tourLibrary = await createLibrary(services.apiBase, services.ownerCookie, services.workspaceId, {
    name: '计量带看',
    validUntil: null,
    tourPortrait: singlePortrait(),
  })
  const text = '我们从生产区走向包装区。'
  const id = await createGenerationTaskViaApi(services, {
    name: '合成带看',
    tourLibrary,
    profileKey: 'tour-progress-async',
    budgetCny: '0.01',
    segments: [
      { text, duration: 5 },
      { text: '接下来参观包装区的自动化设备。', duration: 6 },
    ],
  })
  return { id, text }
}

async function reviewAndExtractWardrobe(
  page: Page,
  id: string,
  text: string,
  first: NonNullable<GenerationEnvelope['attempt']>,
) {
  seedGeneratedArtifact(services, first)
  delete bill.prices
  bill.confirmed = false
  setSegmentReviewScenario(services, text, { durationMs: 2400 })
  await clickAndAwait(page, page.getByTestId('segment-review-button-0'), 'POST', '/segments/0/review', 200)
  await page.getByTestId('segment-confirm-button-0').click()
  await clickAndAwait(page, page.getByTestId('segment-confirm-submit-0'), 'POST', '/segments/0/confirm', 200)
  services.mediaSimulator!.setFrameFixture(first.artifact!.platformVersionId, {
    bytes: syntheticPng(496, 864, [120, 150, 180]),
    width: 496,
    height: 864,
    contentType: 'image/png',
  })
  const wardrobe = await ownerApi(
    services,
    'POST',
    generationPath(services, id).replace(/generation$/u, 'wardrobe/extract'),
    {
      expectedVersion: (await getTaskViaApi(services, id)).version,
      crop: { x: 48, y: 220, width: 400, height: 400 },
    },
  )
  expect(wardrobe.status, wardrobe.text).toBe(200)
  await reloadAndOpenGenerationTask(page, services, id)
}

test('JM-010/012 带看已有低限，首段报价、续段缺价待核与重做真零', async ({ page }) => {
  seedTourProgressProfile(services)
  const before = bill.submitted.length
  await seedGenerationWebUsage(services, { limit: 9750000, ratePerSecond: 500000 })
  bill.prices = { '480p': { source: 'provider', estimate: '12.000000', charge: '3.250000' } }
  const { id, text } = await createMeteredTour()
  const read = () => getBudgetViaApi(services, id)
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  await openGenerationTask(page, services, id)
  const button = (key: string) => page.getByTestId('narration-' + key)
  await expect(button('generation-submit-1')).toBeEnabled()
  await page.getByTestId('jm-price-1').screenshot({ path: test.info().outputPath('tour.png') })
  const first = await submitTourFirst(page, id)
  expect((await read()).requests).toMatchObject([
    { estimated_amount: 12000000, settled_amount: 3250000, reservation_id: null },
  ])
  await reviewAndExtractWardrobe(page, id, text, first)
  await expect(button('generation-submit-2')).toBeEnabled()
  const second = await generate(page, 'generation-submit-2', 'submit', id)
  expect((await read()).requests).toContainEqual(
    expect.objectContaining({
      segment_index: 2,
      usage_id: expect.any(String),
      charged_cny: null,
      cost_state: 'pending',
      estimated_amount_cny: null,
    }),
  )
  bill.prices = { '480p': { source: 'provider', estimate: '0.000000', charge: '0.000000' } }
  await clickAndAwait(page, button('generation-remake-preview-2'), 'GET', '/generation/remake-preview', 200)
  await expect(button('remake-confirm-2')).toBeEnabled()
  expect(bill.submitted.length - before).toBe(2)
  await expect(button('remake-budget-2')).toContainText('仅计量，不限预算')
  await button('remake-preview-2').screenshot({ path: test.info().outputPath('tour-remake.png') })
  const replacement = await generate(page, 'remake-confirm-2', 'remake', id)
  // 两单都受理后再放出实扣，避免旧单回执变更已确认的预览版本。
  bill.confirmed = true
  const refresh = (attemptId: string) =>
    ownerApi(services, 'POST', generationPath(services, id, '/refresh'), { attemptId })
  expect((await refresh(second.attemptId)).status).toBe(200)
  expect((await refresh(second.attemptId)).status).toBe(200)
  expect((await refresh(replacement.attemptId)).status).toBe(200)
  const result = await read()
  expect(result.requests).toHaveLength(3)
  expect(result.requests).toContainEqual(
    expect.objectContaining({ charged_cny: { currency: 'CNY', amount: '0.000000' }, status: 'settled' }),
  )
  expect(result).toMatchObject({
    account: { limit_amount: 9750000 },
    actual_spent_total: 6500000,
    reserved_total: 0,
    reconciliation: { balanced: true },
  })
  expect(bill.submitted.length - before).toBe(3)
  expect(blocked).toEqual([])
})

async function submitTourFirst(page: Page, id: string) {
  const body = {
    expectedVersion: (await getTaskViaApi(services, id)).version,
    segmentIndex: 1,
    idempotencyKey: 'tour-first',
    expectedPriceVersion: bill.priceVersion,
  }
  const submit = () => ownerApi(services, 'POST', generationPath(services, id, '/submit'), body)
  const response = await submit()
  expect(response.status, response.text).toBe(200)
  const first = response.body.attempt as NonNullable<GenerationEnvelope['attempt']>
  expect((await submit()).body).toMatchObject({ replayed: true, attempt: { attemptId: first.attemptId } })
  const mismatch = await ownerApi(services, 'POST', generationPath(services, id, '/submit'), {
    ...body,
    segmentIndex: 2,
  })
  expect(mismatch.status).toBe(409)
  expect(mismatch.body.code).toBe('JM_GENERATION_CONFLICT')
  const fresh = await ownerApi(services, 'POST', generationPath(services, id, '/refresh'), {
    attemptId: first.attemptId,
  })
  const attempt = fresh.body.attempt as NonNullable<GenerationEnvelope['attempt']>
  expect(attempt).toMatchObject({ status: 'succeeded', price_version: bill.priceVersion })
  await reloadAndOpenGenerationTask(page, services, id)
  return attempt
}
