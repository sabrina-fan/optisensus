import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolvePlatformIntent } from '../src/jm/budget-receipt.ts'
import type { UnifiedUsageDetail } from '../src/unified-usage.ts'

type Input = Parameters<typeof resolvePlatformIntent>[0]
const invocationId = 'inv-qa'
const usageId = 'usage-qa'
const providerRequestId = 'provider-qa'
const intent: Input['intent'] = {
  kind: 'platform',
  invocationId,
  usageId,
  providerRequestId,
  releaseKind: 'cancelled',
  reason: 'cancelled',
}

function detailOf(fee: number | null): UnifiedUsageDetail {
  return {
    subjectKind: 'model_invocation',
    subjectId: invocationId,
    usageId,
    executionId: null,
    assetVersionId: null,
    state: fee === null ? 'unknown' : 'settled',
    quantity: fee === null ? 0 : 1,
    receipts: [
      {
        receiptId: 'receipt-qa',
        executionId: null,
        usageId,
        attemptId: null,
        provider: 'synthetic',
        providerRequestId,
        receiptKey: 'model:inv-qa',
        sequence: 0,
        outcome: 'cancelled',
        contentDigest: 'b'.repeat(64),
        receivedAt: '2026-01-01T00:00:00Z',
        meters: [
          { unit: 'provider_fee_micros', source: fee === null ? 'unknown' : 'measured', quantity: fee },
        ],
      },
    ],
    totals: [
      { unit: 'provider_fee_micros', measured: fee, estimated: null, unknownCount: fee === null ? 1 : 0 },
    ],
  }
}

function resolveDetail(detail: UnifiedUsageDetail, changes: Partial<Input['intent']> = {}) {
  const deps: Input['deps'] = {
    traceId: 'trace-qa',
    models: {
      async getUsageDetail() {
        return detail
      },
    },
  }
  return resolvePlatformIntent({
    deps,
    task: { id: 'task', ownerNamespace: 'jm', projectId: 'project' },
    context: {
      userId: 'actor',
      scope: { ownerNamespace: 'jm', workspaceId: 'workspace', projectId: 'project', workbench: 'jm' },
    },
    record: { invocationId, providerRequestId, origin: null },
    intent: { ...intent, ...changes },
  })
}

test('JM 取消后按模型账单实测费用结算，平台执行号为空', async () => {
  assert.deepEqual(await resolveDetail(detailOf(37)), {
    kind: 'settle',
    executionId: providerRequestId,
    usageId,
    providerRequestId,
    measuredFeeMicros: 37,
  })
})

test('未报费用保留原单引用，晚到回包只接受同单同供应商', async () => {
  const pending = await resolveDetail(detailOf(null))
  assert.equal(pending.kind, 'review')
  assert.equal(pending.usageId, usageId)
  assert.equal(pending.executionId, providerRequestId)
  assert.equal(pending.providerRequestId, providerRequestId)
  const paid = detailOf(37)
  const receipt = paid.receipts[0]!
  for (const change of [
    { subjectKind: 'media_execution' },
    { subjectId: 'other' },
    { usageId: 'other' },
    { receipts: [{ ...receipt, usageId: 'other' }] },
    { receipts: [{ ...receipt, providerRequestId: 'other' }] },
    { receipts: [receipt, { ...receipt, providerRequestId: 'other' }] },
    { receipts: [{ ...receipt, providerRequestId: null }] },
    { executionId: providerRequestId, receipts: [] },
    { executionId: providerRequestId, receipts: [{ ...receipt, providerRequestId: 'other' }] },
  ]) {
    const rejected = await resolveDetail({ ...paid, ...change })
    assert.equal(rejected.kind, 'review')
    assert.equal(rejected.reason, 'usage_reference_mismatch')
  }
  assert.equal((await resolveDetail(paid, { providerRequestId: 'other' })).kind, 'review')
  assert.equal((await resolveDetail(paid, { invocationId: 'other' })).kind, 'review')
  assert.equal((await resolveDetail(paid)).kind, 'settle')
})

test('已确认取消并释放的原单退用户预留，平台未知费用不改写为零，矛盾账单留待核对', async () => {
  const released = { ...detailOf(null), state: 'released' as const, receipts: [], totals: [] }
  assert.deepEqual(await resolveDetail(released), {
    kind: 'release',
    releaseKind: 'cancelled',
    reason: 'cancelled',
  })
  assert.equal((await resolveDetail({ ...released, subjectId: 'other' })).kind, 'review')
  const unknown = detailOf(null)
  assert.equal((await resolveDetail(unknown)).kind, 'review')
  const cancelled = { ...unknown, state: 'released' as const }
  const original = structuredClone(cancelled)
  assert.deepEqual(await resolveDetail(cancelled), {
    kind: 'release',
    releaseKind: 'cancelled',
    reason: 'cancelled',
  })
  assert.deepEqual(cancelled, original)
  assert.equal((await resolveDetail(cancelled, { releaseKind: 'released' })).kind, 'review')
  const otherOutcome = cancelled.receipts.map((r) => ({ ...r, outcome: 'succeeded' }))
  assert.equal((await resolveDetail({ ...cancelled, receipts: otherOutcome })).kind, 'review')
  assert.equal((await resolveDetail({ ...detailOf(37), state: 'released' })).kind, 'review')
  assert.equal((await resolveDetail({ ...cancelled, receipts: [] })).kind, 'review')
  const estimated = cancelled.receipts.map((r) => ({
    ...r,
    meters: [{ unit: 'provider_fee_micros' as const, source: 'estimated', quantity: 0 }],
  }))
  assert.equal((await resolveDetail({ ...cancelled, receipts: estimated })).kind, 'review')
  const zero = detailOf(0)
  assert.equal((await resolveDetail(zero)).kind, 'settle')
  assert.equal((await resolveDetail({ ...zero, receipts: [] })).kind, 'review')
  assert.equal((await resolveDetail({ ...zero, receipts: detailOf(null).receipts })).kind, 'review')
  assert.equal((await resolveDetail({ ...zero, totals: detailOf(null).totals })).kind, 'review')
})

const yuan = (amount: string) => ({ currency: 'CNY', amount })
const checkCnyReceipt = (overrides: Record<string, unknown>) => {
  const models = {
    async getUsageDetail() {
      return detailOf(37)
    },
    async getUsageCost(caller: unknown, id: string, trace: string) {
      assert.deepEqual(caller, { ownerNamespace: 'jm', actorId: 'actor' })
      assert.equal(id, usageId)
      assert.equal(trace, 'trace-qa')
      return {
        usageId,
        subjectKind: 'model_invocation',
        subjectId: invocationId,
        state: 'pending',
        estimatedCny: yuan('5'),
        calculatedCny: yuan('3.25'),
        chargedCny: null,
        priceVersion: 'v1',
        ...overrides,
      }
    },
  }
  const task = {
    id: 'task',
    ownerNamespace: 'jm',
    projectId: 'project',
    feeCurrency: 'CNY' as const,
    budgetRequests: [
      {
        feeCurrency: 'CNY' as const,
        expectedPriceVersion: 'v1',
        estimatedAmount: 5000000,
        idempotencyKey: 'key',
      },
    ],
  }
  return resolvePlatformIntent({
    deps: { traceId: 'trace-qa', models },
    task,
    context: {
      userId: 'actor',
      scope: { ownerNamespace: 'jm', workspaceId: 'workspace', projectId: 'project', workbench: 'jm' },
    },
    record: { invocationId, providerRequestId, origin: null, budgetRequestKey: 'key' },
    intent,
  })
}
test('JM-CNY 同一调用以确认实扣为准，部分费用、冲突或冒用其他调用均不结算', async () => {
  assert.partialDeepStrictEqual(await checkCnyReceipt({}), {
    kind: 'review',
    cost: { state: 'pending', calculated: 3250000, charged: null },
  })
  const confirmed = { state: 'confirmed', chargedCny: yuan('3.25') }
  assert.partialDeepStrictEqual(await checkCnyReceipt(confirmed), {
    kind: 'settle',
    cost: { state: 'confirmed', charged: 3250000 },
  })
  assert.partialDeepStrictEqual(await checkCnyReceipt({ ...confirmed, chargedCny: yuan('3.1') }), {
    kind: 'settle',
    cost: { calculated: 3250000, charged: 3100000 },
  })
  for (const changes of [
    { priceVersion: 'other' },
    { estimatedCny: yuan('6') },
    { state: 'conflict' },
    { subjectId: 'other' },
    { usageId: 'other' },
    { chargedCny: null },
    { chargedCny: yuan('0.0000001') },
    { chargedCny: { currency: 'USD', amount: '1' } },
  ]) {
    assert.equal((await checkCnyReceipt({ ...confirmed, ...changes })).kind, 'review')
  }
})
