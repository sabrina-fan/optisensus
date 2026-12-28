import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  computeBudgetEstimate,
  jmLedgerTaskKey,
  quoteSignature,
  resolvePricingRuleForProfile,
  segmentGenerationProfile,
  type BudgetPricingRule,
} from '../src/jm/budget-estimate.ts'
import {
  parseMarkReviewBody,
  parseReleaseBudgetBody,
  parseReserveBudgetBody,
  parseReverseBudgetBody,
  parseSettleBudgetBody,
  parseTaskBudgetBody,
} from '../src/jm/budget-policy.ts'
import type { JmBudgetRequestRecord, JmTaskRecord } from '../src/jm/types.ts'

function sampleTask(overrides: Partial<JmTaskRecord> = {}): JmTaskRecord {
  return {
    id: 'jmt_sample_1',
    workspaceId: 'ws_1',
    ownerNamespace: 'ns_1',
    workbench: 'jm',
    projectId: 'prj_1',
    name: '合成预算任务',
    kind: 'narration',
    script: '第一段测试文案。第二段测试文案。',
    scene: '明亮客厅',
    speed: 4.5,
    budget: 1000,
    spent: 0,
    segments: [
      { index: 1, text: '第一段测试文案。', duration: 24, speech_rate: 4.5, status: 'draft', cost: 0 },
      { index: 2, text: '第二段测试文案。', duration: 24, speech_rate: 4.5, status: 'draft', cost: 0 },
    ],
    durationSource: 'auto',
    expectedSeconds: null,
    timing: null,
    paceProfile: null,
    paceAnalysis: null,
    shootingMode: 'tripod',
    wardrobe: '',
    tailFrameState: null,
    generationState: null,
    promptHistory: [],
    budgetRequests: [],
    libraryId: 'lib_1',
    libraryName: '素材库',
    materialRevision: 'rev_1',
    modelProfileKey: 'video-primary',
    modelConfigVersion: 1,
    modelParameters: { prompt: '合成提示', ratio: '720p' },
    createdByUserId: 'usr_1',
    version: 1,
    roundNumber: 1,
    roundKey: 'r1',
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:00.000Z',
    ...overrides,
    tourSettings: overrides.tourSettings ?? null,
  }
}

function ruleOf(id: string, taskKind: string, model: string, ratePerSecond: number): BudgetPricingRule {
  return {
    id,
    taskKind,
    operation: 'video.generate',
    model,
    version: 1,
    active: true,
    unit: 'provider_fee_micros',
    ratePerSecond,
    multiplierNumerator: 1,
    multiplierDenominator: 1,
  }
}

function sampleRules(): BudgetPricingRule[] {
  return [
    ruleOf('prul_other', 'jm_video_720p', 'other-model', 99),
    ruleOf('prul_720', 'jm_video_720p', 'synthetic-video-v1', 20),
    ruleOf('prul_480', 'jm_video_480p', 'synthetic-video-v1', 9),
  ]
}

function sampleAccount(
  overrides: Partial<{
    reservedAmount: number
    settledAmount: number
    reversedAmount: number
    availableAmount: number
  }> = {},
) {
  return {
    model: 'synthetic-video-v1',
    unit: 'provider_fee_micros',
    limitAmount: 5000,
    reservedAmount: 0,
    settledAmount: 0,
    reversedAmount: 0,
    availableAmount: 5000,
    ...overrides,
  }
}

function requestOf(overrides: Partial<JmBudgetRequestRecord> = {}): JmBudgetRequestRecord {
  return {
    idempotencyKey: 'req-seg-1',
    requestDigest: 'd'.repeat(64),
    ledgerTaskKey: jmLedgerTaskKey('jmt_sample_1', 'req-seg-1'),
    reservationId: 'brsv_1',
    segmentIndex: 1,
    durationSec: 24,
    resolution: '720p',
    aspectRatio: '9:16',
    mode: 'standard',
    quoteSignature: 'q'.repeat(64),
    pricingRuleId: 'prul_720',
    pricingRuleVersion: 1,
    ratePerSecond: 20,
    modelProfileKey: 'video-primary',
    modelConfigVersion: 1,
    modelId: 'synthetic-video-v1',
    unit: 'provider_fee_micros',
    status: 'reserved',
    estimatedAmount: 480,
    reservedAmount: 480,
    settledAmount: 0,
    reversedAmount: 0,
    measuredQuantity: null,
    executionId: null,
    usageId: null,
    providerRequestId: null,
    reviewReason: null,
    releaseReason: null,
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:00.000Z',
    settledAt: null,
    releasedAt: null,
    ...overrides,
  }
}

test('连续口播首段 720p 普通模式、后续 480p 样片模式，带看全段 480p，参数覆盖生效', () => {
  assert.deepEqual(segmentGenerationProfile('narration', 1, {}), {
    resolution: '720p',
    aspectRatio: '9:16',
    mode: 'standard',
    referenceMode: 'all_reference',
  })
  assert.deepEqual(segmentGenerationProfile('narration', 2, {}), {
    resolution: '480p',
    aspectRatio: '9:16',
    mode: 'draft',
    referenceMode: 'all_reference',
  })
  assert.deepEqual(segmentGenerationProfile('tour', 1, {}), {
    resolution: '480p',
    aspectRatio: '9:16',
    mode: 'draft',
    referenceMode: 'all_reference',
  })
  assert.equal(segmentGenerationProfile('narration', 1, { ratio: '480p' }).resolution, '480p')
  assert.equal(segmentGenerationProfile('narration', 1, { resolution: '1080p' }).resolution, '1080p')
})

test('样片模式固定 480p 且首段合法档位覆盖保留', () => {
  const draft = {
    resolution: '480p',
    aspectRatio: '9:16',
    mode: 'draft',
    referenceMode: 'all_reference',
  }
  const overrides = [
    {},
    { ratio: '480p' },
    { ratio: '720p' },
    { ratio: '1080p' },
    { resolution: '480p' },
    { resolution: '720p' },
    { resolution: '1080p' },
  ]
  for (const parameters of overrides) {
    assert.deepEqual(segmentGenerationProfile('narration', 2, parameters), draft)
    assert.deepEqual(segmentGenerationProfile('narration', 3, parameters), draft)
    assert.deepEqual(segmentGenerationProfile('tour', 1, parameters), draft)
    assert.deepEqual(segmentGenerationProfile('tour', 2, parameters), draft)
  }
  const standard = (resolution: '720p' | '1080p') => ({
    resolution,
    aspectRatio: '9:16',
    mode: 'standard',
    referenceMode: 'all_reference',
  })
  assert.deepEqual(segmentGenerationProfile('narration', 1, {}), standard('720p'))
  assert.deepEqual(segmentGenerationProfile('narration', 1, { resolution: '720p' }), standard('720p'))
  assert.deepEqual(segmentGenerationProfile('narration', 1, { resolution: '1080p' }), standard('1080p'))
  assert.deepEqual(segmentGenerationProfile('narration', 1, { resolution: '480p' }), draft)
})

test('预算估算对覆盖参数使用统一 profile，不构造 draft 非 480p 组合', () => {
  const rules = sampleRules()
  const ledgerTotals = { reserved: 0, settled: 0, reversed: 0, entryCount: 0 }
  const tour = computeBudgetEstimate({
    task: sampleTask({ kind: 'tour', modelParameters: { prompt: '带看提示', ratio: '1080p' } }),
    modelId: 'synthetic-video-v1',
    rules,
    account: sampleAccount(),
    ledgerTotals,
  })
  assert.deepEqual(
    tour.rows.map((row) => [row.profile.resolution, row.profile.mode]),
    [
      ['480p', 'draft'],
      ['480p', 'draft'],
    ],
  )
  assert.equal(tour.rows[0]?.estimated_amount, 216)
  const narration = computeBudgetEstimate({
    task: sampleTask({ modelParameters: { prompt: '口播提示', resolution: '1080p' } }),
    modelId: 'synthetic-video-v1',
    rules,
    account: sampleAccount(),
    ledgerTotals,
  })
  assert.deepEqual(
    narration.rows.map((row) => [row.profile.resolution, row.profile.mode]),
    [
      ['1080p', 'standard'],
      ['480p', 'draft'],
    ],
  )
  assert.equal(narration.rows[1]?.estimated_amount, 216)
})

test('定价规则严格按模型匹配并支持分辨率回退，缺价目时暂停付费提交', () => {
  const rules = sampleRules()
  assert.equal(resolvePricingRuleForProfile(rules, 'synthetic-video-v1', '720p')?.id, 'prul_720')
  assert.equal(resolvePricingRuleForProfile(rules, 'synthetic-video-v1', '480p')?.id, 'prul_480')
  assert.equal(resolvePricingRuleForProfile(rules, 'unknown-model', '720p'), null)
  const unverified = computeBudgetEstimate({
    task: sampleTask({ budget: 1000 }),
    modelId: 'synthetic-video-v1',
    rules: [],
    account: null,
    ledgerTotals: { reserved: 0, settled: 0, reversed: 0, entryCount: 0 },
  })
  assert.equal(unverified.pricing_status, 'unverified')
  assert.equal(unverified.estimated_total, null)
  assert.equal(unverified.paused, true)
  assert.equal(unverified.pause_reason, 'PRICING_RULE_MISSING')
  assert.equal(unverified.rows[0]?.estimated_amount, null)
})

test('逐段报价随修改时长或参数重算，报价签名变化且预算差额分别核算预估/预留/实耗', () => {
  const rules = sampleRules()
  const initial = computeBudgetEstimate({
    task: sampleTask({ budget: 1 }),
    modelId: 'synthetic-video-v1',
    rules,
    account: sampleAccount(),
    ledgerTotals: { reserved: 0, settled: 0, reversed: 0, entryCount: 0 },
  })
  assert.equal(initial.rows[0]?.estimated_amount, 480)
  assert.equal(initial.rows[1]?.estimated_amount, 216)
  assert.equal(initial.estimated_total, 696)
  assert.equal(initial.task_budget_shortfall, 695)
  assert.equal(initial.paused, true)
  const shorter = sampleTask({
    budget: 1200,
    segments: [
      { index: 1, text: '第一段测试文案。', duration: 10, speech_rate: 4.5, status: 'draft', cost: 0 },
      { index: 2, text: '第二段测试文案。', duration: 24, speech_rate: 4.5, status: 'draft', cost: 0 },
    ],
  })
  const requoted = computeBudgetEstimate({
    task: shorter,
    modelId: 'synthetic-video-v1',
    rules,
    account: sampleAccount(),
    ledgerTotals: { reserved: 0, settled: 0, reversed: 0, entryCount: 0 },
  })
  assert.equal(requoted.rows[0]?.estimated_amount, 200)
  assert.equal(requoted.estimated_total, 416)
  assert.equal(requoted.shortfall, 0)
  assert.equal(requoted.paused, false)
  assert.notEqual(requoted.rows[0]?.quote_signature, initial.rows[0]?.quote_signature)
  const task = sampleTask()
  const sigA = quoteSignature(
    task,
    task.segments[0]!,
    segmentGenerationProfile('narration', 1, {}),
    rules[2]!,
  )
  const sigB = quoteSignature(
    sampleTask({ modelParameters: { prompt: '合成提示', ratio: '480p' } }),
    task.segments[0]!,
    segmentGenerationProfile('narration', 1, { ratio: '480p' }),
    rules[2]!,
  )
  assert.notEqual(sigA, sigB)
})

function reconciledTaskFixture(): JmTaskRecord {
  return sampleTask({
    budget: 2000,
    budgetRequests: [
      requestOf({
        idempotencyKey: 'req-seg-1',
        segmentIndex: 1,
        status: 'settled',
        estimatedAmount: 480,
        reservedAmount: 0,
        settledAmount: 450,
        reversedAmount: 50,
        measuredQuantity: 450,
      }),
      requestOf({
        idempotencyKey: 'req-seg-2',
        segmentIndex: 2,
        status: 'review_required',
        estimatedAmount: 216,
        reservedAmount: 216,
        reviewReason: 'measured_usage_missing:provider_fee_micros',
      }),
    ],
  })
}

test('预留、结算、冲正与账本对账分离显示且检测差异', () => {
  const rules = sampleRules()
  const task = reconciledTaskFixture()
  const balanced = computeBudgetEstimate({
    task,
    modelId: 'synthetic-video-v1',
    rules,
    account: sampleAccount({
      reservedAmount: 216,
      settledAmount: 450,
      reversedAmount: 50,
      availableAmount: 4384,
    }),
    ledgerTotals: { reserved: 216, settled: 450, reversed: 50, entryCount: 4 },
  })
  assert.equal(balanced.rows[0]?.actual_spent_amount, 400)
  assert.equal(balanced.rows[1]?.state, 'review_required')
  assert.equal(balanced.reserved_total, 216)
  assert.equal(balanced.actual_spent_total, 400)
  assert.equal(balanced.reversed_total, 50)
  assert.equal(balanced.reconciliation.balanced, true)
  const drifted = computeBudgetEstimate({
    task,
    modelId: 'synthetic-video-v1',
    rules,
    account: sampleAccount({
      reservedAmount: 0,
      settledAmount: 450,
      reversedAmount: 50,
      availableAmount: 4600,
    }),
    ledgerTotals: { reserved: 0, settled: 450, reversed: 50, entryCount: 4 },
  })
  assert.equal(drifted.reconciliation.balanced, false)
  assert.equal(drifted.reconciliation.diff_reserved, 216)
})

test('预算请求体校验拒绝零预算、非法幂等键与伪造身份字段', () => {
  assert.equal(parseTaskBudgetBody({ expectedVersion: 1, budget: 0 }).ok, false)
  assert.equal(parseTaskBudgetBody({ expectedVersion: 1, budget: -5 }).ok, false)
  assert.equal(parseTaskBudgetBody({ expectedVersion: 1, budget: 1200 }).ok, true)
  const tampered = parseTaskBudgetBody({ expectedVersion: 1, budget: 1200, ownerNamespace: 'ns_x' })
  assert.equal(tampered.ok, false)
  if (!tampered.ok) assert.equal(tampered.tampered, true)
  assert.equal(parseReserveBudgetBody({ segmentIndex: 1, idempotencyKey: 'req-1' }).ok, true)
  assert.equal(parseReserveBudgetBody({ segmentIndex: 0, idempotencyKey: 'req-1' }).ok, false)
  assert.equal(parseReserveBudgetBody({ segmentIndex: 1, idempotencyKey: 'bad key!' }).ok, false)
  assert.equal(parseReleaseBudgetBody({ reason: 'cancel_before_submit', kind: 'cancelled' }).ok, true)
  assert.equal(parseMarkReviewBody({ reason: 'receipt_timeout', providerRequestId: 'prov-1' }).ok, true)
  assert.equal(
    parseSettleBudgetBody({ executionId: 'exe-1', usageId: 'use-1', measuredFeeMicros: null }).ok,
    true,
  )
  assert.equal(
    parseSettleBudgetBody({ executionId: 'exe-1', usageId: 'use-1', measuredFeeMicros: 450 }).ok,
    true,
  )
  assert.equal(parseReverseBudgetBody({ amount: 50, reason: 'refund', idempotencyKey: 'rev-1' }).ok, true)
  assert.equal(parseReverseBudgetBody({ amount: 0, reason: 'refund', idempotencyKey: 'rev-1' }).ok, false)
})

test('单段准入：旧支出向上取整，当前报价与任务和账户可用额分别比较', () => {
  for (const [budget, availableAmount, reason] of [
    [581, 480, null],
    [580, 480, 'TASK_BUDGET_EXCEEDED'],
    [581, 479, 'ACCOUNT_BUDGET_EXCEEDED'],
  ] as const) {
    const quote = computeBudgetEstimate({
      task: sampleTask({ budget, spent: 100.25 }),
      modelId: 'synthetic-video-v1',
      rules: sampleRules(),
      account: sampleAccount({ availableAmount, reservedAmount: 5000 - availableAmount }),
      ledgerTotals: { reserved: 0, settled: 0, reversed: 0, entryCount: 0 },
    })
    assert.equal(quote.rows[0]?.pause_reason, reason)
    assert.equal(quote.rows[0]?.can_reserve, reason === null)
    assert.equal(quote.rows[1]?.can_reserve, true)
  }
})
