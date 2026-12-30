import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jmRemakePath, jmRemakePreviewPath } from '../lib/jm-generation-client.ts'
import {
  remakeBudgetText,
  remakeCompositionRelationText,
  remakeCostText,
  remakeStaleSegmentLine,
  remakeStaleSegmentsAttr,
} from '../lib/jm-generation-format.ts'
import { parseGenerationAttemptValue, parseRemakePreviewEnvelope } from '../lib/jm-generation-parse.ts'
import type { JmRemakePreview } from '../lib/jm-generation-types.ts'

type CurrentVersion = NonNullable<JmRemakePreview['currentVersion']>
type Composition = NonNullable<JmRemakePreview['composition']>
type CompositionInput = Pick<
  Composition,
  | 'latestStatus'
  | 'latestHistoricalReason'
  | 'latestStaleSegments'
  | 'afterStatus'
  | 'afterHistoricalReason'
  | 'becomesHistorical'
  | 'afterStaleSegments'
>

function currentVersionOf(): CurrentVersion {
  return {
    versionId: 'jmv_manual_one',
    versionNumber: 1,
    sha256: 'a'.repeat(64),
    fileName: '首段红4秒.mp4',
    contentType: 'video/mp4',
    byteSize: 1024,
  }
}

function otherSegmentsOf(): JmRemakePreview['otherSegments'] {
  return [
    {
      segmentIndex: 2,
      activeVersionId: 'jmv_manual_two',
      versionNumber: 1,
      sha256: 'b'.repeat(64),
      fileName: '第二段蓝4秒.mp4',
      byteSize: 1024,
      unchanged: true,
    },
  ]
}

function costOf(): JmRemakePreview['cost'] {
  return {
    unit: 'provider_fee_micros',
    additionalEstimatedAmount: 500,
    pricingStatus: 'configured',
    pricingRuleId: 'jpr_1',
    pricingRuleVersion: 1,
    ratePerSecond: 100,
    taskBudget: 5000,
    committedAmount: 0,
    remainingBefore: 5000,
    remainingAfter: 4500,
    accountAvailableBefore: 5_000_000,
    accountAvailableAfter: 4_999_500,
    shortfall: 0,
    accountShortfall: 0,
  }
}

function compositionOf(
  input: CompositionInput = {
    latestStatus: 'current',
    latestHistoricalReason: null,
    latestStaleSegments: [],
    afterStatus: 'historical',
    afterHistoricalReason: 'segment_changed',
    becomesHistorical: true,
    afterStaleSegments: [{ segmentIndex: 1, composedVersionNumber: 1, activeVersionNumber: 2 }],
  },
): Composition {
  return {
    latestCompositionId: 'jmc_one',
    latestVersionNumber: 1,
    ...input,
  }
}

function previewOf(overrides: Partial<JmRemakePreview> = {}): JmRemakePreview {
  return {
    taskId: 'jmt_remake',
    taskVersion: 7,
    segmentIndex: 1,
    eligible: true,
    blockers: [],
    currentVersion: currentVersionOf(),
    nextVersionNumber: 2,
    relation: 'replace_active_keep_history',
    otherSegments: otherSegmentsOf(),
    plan: {
      resolution: '720p',
      aspectRatio: '9:16',
      durationSec: 5,
      mode: 'standard',
      prompt: '合成重做提示词',
    },
    model: {
      profileKey: 'video-generation',
      configVersion: 1,
      modelId: 'vendor-l-seedance-jm-generated-v1',
    },
    cost: costOf(),
    composition: compositionOf(),
    previewSignature: 'c'.repeat(64),
    ...overrides,
  }
}

function attemptOf(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    attemptId: 'jmg_attempt_one',
    segmentIndex: 1,
    mode: 'replace',
    status: 'succeeded',
    resolution: '720p',
    aspectRatio: '9:16',
    profileKey: 'video-generation',
    configVersion: 1,
    modelId: 'vendor-l-seedance-jm-generated-v1',
    durationSec: 5,
    prompt: '合成重做提示词',
    parameters: { prompt: '合成重做提示词', durationSec: 5 },
    references: [],
    continuity: null,
    invocationId: 'inv_remake',
    providerRequestId: 'provider-remake',
    idempotencyKey: 'web-gen:remake',
    errorCode: null,
    errorMessage: null,
    stopRequested: false,
    versionId: 'jmv_new',
    versionNumber: 2,
    artifact: {
      platformVersionId: 'av_remake',
      digest: 'd'.repeat(64),
      mediaType: 'video/mp4',
      byteSize: 76844,
      width: 720,
      height: 1280,
      durationMs: 2400,
    },
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:01.000Z',
    completedAt: '2026-12-25T00:00:01.000Z',
    ...extra,
  }
}

function parsePreviewWith(changes: Record<string, unknown>): JmRemakePreview | undefined {
  return parseRemakePreviewEnvelope({
    status: 'ok',
    preview: { ...previewOf(), ...changes },
  })
}

test('JM-011 解析单段重做预览响应，拒绝缺失字段与非法顶层字段', () => {
  const preview = previewOf()
  assert.deepEqual(parseRemakePreviewEnvelope({ status: 'ok', preview }), preview)
  assert.equal(parseRemakePreviewEnvelope({ status: 'ok', ...preview }), undefined)
  assert.equal(parsePreviewWith({ previewSignature: 'abc' }), undefined)
  assert.equal(parsePreviewWith({ eligible: 'true' }), undefined)
  assert.equal(parsePreviewWith({ relation: 'replace_active' }), undefined)
  assert.equal(parsePreviewWith({ blockers: [{ code: 'JM_TASK_BUDGET_EXCEEDED' }] }), undefined)
  const withHistorical = previewOf({
    eligible: false,
    blockers: [
      { code: 'JM_TASK_BUDGET_EXCEEDED', message: '任务预算不足' },
      { code: 'JM_GENERATION_STOPPED', message: '任务已停止，不能继续重做分段' },
    ],
    currentVersion: null,
    plan: null,
    model: null,
    composition: null,
  })
  assert.deepEqual(
    parseRemakePreviewEnvelope({ status: 'ok', preview: withHistorical })?.blockers,
    withHistorical.blockers,
  )
})

test('JM-011 拒绝单段重做预览中的非法嵌套字段', () => {
  const preview = previewOf()
  assert.equal(parsePreviewWith({ cost: { ...preview.cost, additionalEstimatedAmount: -1 } }), undefined)
  assert.equal(
    parsePreviewWith({
      otherSegments: [{ ...preview.otherSegments[0]!, unchanged: false }],
    }),
    undefined,
  )
  assert.equal(
    parsePreviewWith({
      composition: { ...preview.composition!, latestStatus: 'stale' },
    }),
    undefined,
  )
  assert.equal(
    parsePreviewWith({
      currentVersion: { ...preview.currentVersion!, fileName: '' },
    }),
    undefined,
  )
})

test('JM-011 生成记录兼容可选预留金额 reservedAmount，拒绝非法金额', () => {
  const parsedWith = parseGenerationAttemptValue(attemptOf({ reservedAmount: 500 }))
  assert.equal(parsedWith?.reservedAmount, 500)
  const parsedNull = parseGenerationAttemptValue(attemptOf({ reservedAmount: null }))
  assert.equal(parsedNull?.reservedAmount, null)
  assert.equal('reservedAmount' in parsedNull!, true)
  const legacy = parseGenerationAttemptValue(attemptOf())
  assert.ok(legacy)
  assert.equal('reservedAmount' in legacy, false)
  assert.equal(parseGenerationAttemptValue(attemptOf({ reservedAmount: -1 })), undefined)
  assert.equal(parseGenerationAttemptValue(attemptOf({ reservedAmount: '500' })), undefined)
})

test('JM-012 展示重做消耗、预算与历史成片状态', () => {
  const preview = previewOf()
  const cost = { ...preview.cost, currency: 'CNY' as const }
  assert.equal(remakeCostText(cost), '新增预计消耗：0.000500 元')
  assert.equal(
    remakeCostText({
      ...cost,
      additionalEstimatedAmount: null,
      pricingStatus: 'unverified',
    }),
    '新增预计消耗：待核价',
  )
  assert.equal(
    remakeBudgetText(cost),
    '任务预算 0.005000 元 · 已占用 0.000000 元 · 重做前剩余 0.005000 元 · 重做后剩余 0.004500 元 · 平台账户可用 5.000000 元 → 4.999500 元',
  )
  assert.match(
    remakeBudgetText({
      ...cost,
      committedAmount: 4600,
      remainingBefore: 400,
      remainingAfter: -100,
      shortfall: 100,
      accountAvailableBefore: null,
      accountAvailableAfter: null,
      accountShortfall: 500,
    }),
    /预算差额 0\.000100 元/u,
  )
})

test('JM-012 展示旧新版本关系与重新合成提示', () => {
  const preview = previewOf()
  assert.equal(
    remakeStaleSegmentLine({ segmentIndex: 1, composedVersionNumber: 1, activeVersionNumber: 2 }),
    '第1段：成片使用 v1（当前 v2）',
  )
  assert.equal(
    remakeStaleSegmentLine({ segmentIndex: 2, composedVersionNumber: 3, activeVersionNumber: null }),
    '第2段：成片使用 v3（当前 无）',
  )
  assert.equal(
    remakeStaleSegmentsAttr([
      { segmentIndex: 1, composedVersionNumber: 1, activeVersionNumber: 2 },
      { segmentIndex: 2, composedVersionNumber: 3, activeVersionNumber: null },
    ]),
    '1:1->2,2:3->none',
  )
  const currentText = remakeCompositionRelationText(preview.composition)
  assert.match(currentText, /旧成片 v1 当前为当前版本/u)
  assert.match(currentText, /历史版本/u)
  assert.match(currentText, /重新合成/u)
  const historical = remakeCompositionRelationText(
    compositionOf({
      latestStatus: 'historical',
      latestHistoricalReason: 'segment_changed',
      latestStaleSegments: [{ segmentIndex: 1, composedVersionNumber: 1, activeVersionNumber: 2 }],
      afterStatus: 'historical',
      afterHistoricalReason: 'segment_changed',
      becomesHistorical: false,
      afterStaleSegments: [{ segmentIndex: 1, composedVersionNumber: 1, activeVersionNumber: 3 }],
    }),
  )
  assert.match(historical, /已是历史版本（片段已更换）/u)
  assert.match(historical, /不会标为当前版本/u)
  assert.equal(remakeCompositionRelationText(null), '尚无成片，重做不会影响历史成片。')
})

test('JM-012 重做路径携带分段序号且对工作区、项目与任务编码', () => {
  assert.equal(
    jmRemakePreviewPath('ws one', 'prj one', 'jmt/one', 2),
    '/api/workbench/workspaces/ws%20one/workbenches/jm/projects/prj%20one/jm/tasks/jmt%2Fone/generation/remake-preview?segmentIndex=2',
  )
  assert.equal(
    jmRemakePath('ws one', 'prj one', 'jmt/one'),
    '/api/workbench/workspaces/ws%20one/workbenches/jm/projects/prj%20one/jm/tasks/jmt%2Fone/generation/remake',
  )
})

test('JM-CNY 旧重做预览不推断币种，拒绝双字段金额冲突', () => {
  const legacy = costOf()
  assert.equal(remakeCostText(legacy), '新增预计消耗：待核价')
  assert.equal(remakeBudgetText(legacy), '预算币种待核对')
  const mismatch = { ...legacy, additional_estimated_amount_cny: { currency: 'CNY', amount: '1.000000' } }
  assert.equal(parsePreviewWith({ cost: mismatch }), undefined)
})

test('JM-012 尾帧换版提示指向复核片段，其他参考错误保留原提示', () => {
  const code = 'JM_GENERATION_REFERENCE_INVALID'
  const other = { code, message: '人物参考已过期' }
  const preview = parsePreviewWith({
    eligible: false,
    blockers: [{ code, message: '尾帧缓存与当前首段版本不一致。请使用原上传编号' }, other],
  })
  assert.ok(preview)
  assert.match(preview.blockers[0]!.message, /复核片段.*绑定当前首段并提取尾帧/)
  assert.doesNotMatch(preview.blockers[0]!.message, /上传编号/)
  assert.deepEqual(preview.blockers[1], other)
})

const yuan = (amount: string) => ({ currency: 'CNY', amount })

function unpricedCost() {
  return {
    ...costOf(),
    price_source: 'unknown',
    pricingStatus: 'unverified',
    additionalEstimatedAmount: null,
    remainingAfter: null,
    accountAvailableAfter: null,
    additional_estimated_amount_cny: null,
    rate_per_second_cny: yuan('0.000100'),
    task_budget_cny: yuan('0.005000'),
    committed_amount_cny: yuan('0.000000'),
    remaining_before_cny: yuan('0.005000'),
    remaining_after_cny: null,
    account_available_before_cny: yuan('5.000000'),
    account_available_after_cny: null,
    shortfall_cny: null,
    account_shortfall_cny: null,
  }
}

test('JM-CNY 未知报价保留待核，拒绝非零或单边缺失的差额', () => {
  const cost = unpricedCost()
  const parsed = parsePreviewWith({ cost })
  assert.ok(parsed)
  assert.match(remakeCostText(parsed.cost), /费用未知/u)
  assert.match(remakeBudgetText(parsed.cost), /重做后剩余 待核价/u)
  for (const invalid of [
    { shortfall: 1 },
    { accountShortfall: 1 },
    { shortfall_cny: yuan('0.000000') },
    { account_shortfall_cny: undefined },
    { task_budget_cny: yuan('0.005001') },
    { additionalEstimatedAmount: 0, additional_estimated_amount_cny: yuan('0.000000') },
  ]) {
    assert.equal(parsePreviewWith({ cost: { ...cost, ...invalid } }), undefined)
  }
})

test('JM-CNY 渠道明确报价为零时显示零元，拒绝空差额', () => {
  const cost = unpricedCost()
  const zero = yuan('0.000000')
  const known = {
    ...cost,
    price_source: 'provider',
    pricingStatus: 'configured',
    additionalEstimatedAmount: 0,
    additional_estimated_amount_cny: zero,
    remainingAfter: 5000,
    remaining_after_cny: cost.remaining_before_cny,
    accountAvailableAfter: 5_000_000,
    account_available_after_cny: cost.account_available_before_cny,
    shortfall_cny: zero,
    account_shortfall_cny: zero,
  }
  const free = parsePreviewWith({ cost: known })
  assert.ok(free)
  assert.match(remakeCostText(free.cost), /新增预计消耗：0\.000000 元/u)
  assert.equal(
    parsePreviewWith({ cost: { ...known, shortfall_cny: null, account_shortfall_cny: null } }),
    undefined,
  )
})
