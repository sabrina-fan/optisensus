import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  UNIFIED_USAGE_PATHS,
  measuredMapOf,
  measuredQuantityOf,
  parseUnifiedUsage,
  parseUnifiedUsageDetail,
} from '../src/unified-usage.ts'

const summary = {
  usageId: 'usage_abc-1',
  subjectKind: 'model_invocation',
  subjectId: 'inv-1',
  executionId: null,
  assetVersionId: null,
  state: 'reserved',
  quantity: 1,
}

const receipt = {
  receiptId: 'urcpt_1',
  executionId: 'exec-1',
  usageId: 'usage_abc-1',
  attemptId: null,
  provider: 'synthetic',
  providerRequestId: null,
  receiptKey: 'k',
  sequence: 0,
  outcome: 'succeeded',
  contentDigest: 'a'.repeat(64),
  receivedAt: '2026-01-01T00:00:00.000Z',
  meters: [{ unit: 'provider_fee_micros', source: 'unknown', quantity: null }],
}

const detail = {
  ...summary,
  executionId: 'exec-1',
  assetVersionId: 'av_1',
  state: 'settled',
  totals: [
    { unit: 'provider_fee_micros', measured: null, estimated: null, unknownCount: 1 },
    { unit: 'compute_ms', measured: 17, estimated: null, unknownCount: 0 },
    { unit: 'input_tokens', measured: 4, estimated: null, unknownCount: 0 },
  ],
  receipts: [receipt],
}

test('统一用量概要支持可空引用，详情严格解析 totals 与 receipts', () => {
  assert.equal(UNIFIED_USAGE_PATHS.usage('usage_abc-1'), '/v1/usage/usage_abc-1')
  assert.equal(UNIFIED_USAGE_PATHS.detail('usage_abc-1'), '/v1/usage/usage_abc-1/detail')
  const parsedSummary = parseUnifiedUsage(summary)
  assert.ok(parsedSummary)
  assert.equal(parsedSummary.executionId, null)
  assert.equal(parsedSummary.assetVersionId, null)
  assert.equal('totals' in parsedSummary, false)
  const parsedDetail = parseUnifiedUsageDetail(detail)
  assert.ok(parsedDetail)
  assert.equal(parsedDetail.totals.length, 3)
  assert.equal(parsedDetail.receipts.length, 1)
  assert.equal(parseUnifiedUsage({ ...summary, state: 'done' }), undefined)
  assert.equal(parseUnifiedUsage({ ...summary, usageId: '' }), undefined)
  assert.equal(parseUnifiedUsage({ ...summary, quantity: -1 }), undefined)
  assert.equal(parseUnifiedUsage({ ...summary, executionId: 5 }), undefined)
  assert.equal(parseUnifiedUsage({ ...summary, extra: true }), undefined)
})

test('unknown 费用不可伪造为 0，measuredMapOf 在未知或缺失时返回 null', () => {
  const parsed = parseUnifiedUsageDetail(detail)
  assert.ok(parsed)
  assert.equal(measuredQuantityOf(parsed, 'provider_fee_micros'), null)
  assert.equal(measuredQuantityOf(parsed, 'compute_ms'), 17)
  assert.equal(measuredQuantityOf(parsed, 'audio_ms'), null)
  assert.equal(measuredMapOf(parsed), null)
  assert.notEqual(measuredQuantityOf(parsed, 'provider_fee_micros'), 0)
  const partialUnknown = parseUnifiedUsageDetail({
    ...detail,
    totals: [{ unit: 'provider_fee_micros', measured: 0, estimated: null, unknownCount: 1 }],
  })
  assert.ok(partialUnknown)
  assert.equal(measuredQuantityOf(partialUnknown, 'provider_fee_micros'), null)
  assert.equal(measuredMapOf(partialUnknown), null)
  const nullMeasured = parseUnifiedUsageDetail({
    ...detail,
    totals: [{ unit: 'provider_fee_micros', measured: null, estimated: null, unknownCount: 0 }],
  })
  assert.ok(nullMeasured)
  assert.equal(measuredMapOf(nullMeasured), null)
  const noTotals = parseUnifiedUsageDetail({ ...detail, totals: [] })
  assert.ok(noTotals)
  assert.equal(measuredMapOf(noTotals), null)
  const complete = parseUnifiedUsageDetail({
    ...detail,
    totals: [
      { unit: 'provider_fee_micros', measured: 120, estimated: null, unknownCount: 0 },
      { unit: 'compute_ms', measured: 17, estimated: null, unknownCount: 0 },
    ],
  })
  assert.ok(complete)
  assert.deepEqual(measuredMapOf(complete), { provider_fee_micros: 120, compute_ms: 17 })
})

test('MP-010 中台返回完整单位表时保留实测零费用与 token，不把无关空栏计为零', () => {
  const totals = [
    { unit: 'provider_fee_micros', measured: 0, estimated: null, unknownCount: 0 },
    { unit: 'compute_ms', measured: null, estimated: null, unknownCount: 0 },
    { unit: 'input_tokens', measured: 4, estimated: null, unknownCount: 0 },
    { unit: 'output_tokens', measured: 2, estimated: null, unknownCount: 0 },
    { unit: 'total_tokens', measured: 6, estimated: null, unknownCount: 0 },
    { unit: 'characters', measured: null, estimated: null, unknownCount: 0 },
    { unit: 'audio_ms', measured: null, estimated: null, unknownCount: 0 },
  ]
  const parsed = parseUnifiedUsageDetail({ ...detail, executionId: null, receipts: [], totals })
  assert.ok(parsed)
  assert.deepEqual(measuredMapOf(parsed), {
    provider_fee_micros: 0,
    input_tokens: 4,
    output_tokens: 2,
    total_tokens: 6,
  })
  assert.equal(measuredQuantityOf(parsed, 'compute_ms'), null)
  for (const change of [{ estimated: 5 }, { unknownCount: 1 }, { measured: 1.5 }]) {
    const partial = parseUnifiedUsageDetail({
      ...parsed,
      totals: totals.map((r) => (r.unit === 'audio_ms' ? { ...r, ...change } : r)),
    })
    assert.ok(partial)
    assert.equal(measuredMapOf(partial), null)
  }
})

test('非法或损坏的统一用量详情会被拒绝', () => {
  assert.equal(parseUnifiedUsageDetail({ ...detail, totals: undefined }), undefined)
  assert.equal(parseUnifiedUsageDetail({ ...detail, receipts: undefined }), undefined)
  assert.equal(
    parseUnifiedUsageDetail({
      ...detail,
      totals: [
        { unit: 'compute_ms', measured: 1, estimated: null, unknownCount: 0 },
        { unit: 'compute_ms', measured: 2, estimated: null, unknownCount: 0 },
      ],
    }),
    undefined,
  )
  assert.equal(
    parseUnifiedUsageDetail({
      ...detail,
      totals: [{ unit: 'other_unit', measured: 1, estimated: null, unknownCount: 0 }],
    }),
    undefined,
  )
  assert.equal(
    parseUnifiedUsageDetail({
      ...detail,
      receipts: [{ ...receipt, meters: [{ unit: 'compute_ms', source: 'measured', quantity: -1 }] }],
    }),
    undefined,
  )
  assert.equal(parseUnifiedUsageDetail({ ...detail, usageId: 'different' }), undefined)
})
