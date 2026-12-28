import assert from 'node:assert/strict'
import { credentialAlias, cny } from './qa-model-cost-runtime.mts'
import { generationResponseOf } from './support/jm-010-generation-fixtures.mts'
import type { GenerationAttemptView } from './support/jm-010-generation-types.mts'
import type { Mixed, Task } from './qa-jm-mixed-runtime.mts'

export async function settle(base: Mixed, task: Task, a: GenerationAttemptView, refunds = false) {
  const { before, identity, priced } = await checkOriginal(base, task, a)
  assert.ok(a.providerRequestId)
  const { usageId } = identity
  const bill = {
    usageId,
    providerRequestId: a.providerRequestId,
    credentialAlias,
    billId: 'line-' + a.providerRequestId,
    chargedCny: cny('3.25'),
  }
  await base.post('cost/bills', { ...bill, providerRequestId: 'wrong' }, 409)
  const refresh = async () => generationResponseOf(await task.generate('refresh', { attemptId: a.attemptId }))
  for (let i = 0; i <= (refunds ? 2 : 0); i++) {
    const line =
      i === 0 ? bill : { ...bill, billId: bill.billId + '-refund-' + i, kind: 'refund', chargedCny: cny('1') }
    await Promise.all([base.post('cost/bills', line), base.post('cost/bills', line)])
    const cost = await base.usage(usageId, 'cost')
    assert.partialDeepStrictEqual(cost, {
      ...identity,
      estimatedCny: priced ? cny(a.segmentIndex === 1 ? '5.000125' : '6.000150') : null,
      state: 'confirmed',
      chargedCny: cny('3.250000'),
      ...(i && { refundedCny: cny(i + '.000000') }),
    })
    await Promise.all([refresh(), refresh()])
    const after = await task.budget()
    assert.equal(after.account?.available_amount, 100000000 - after.actual_spent_total)
    const actual = after.requests.find((r) => r.usage_id === usageId)
    assert.partialDeepStrictEqual(actual, {
      status: 'settled',
      provider_request_id: a.providerRequestId,
      settled_amount: 3250000,
      reversed_amount: i * 1000000,
    })
    assert.equal(after.actual_spent_total, before.actual_spent_total + 3250000 - i * 1000000)
    assert.equal(after.reserved_total, 0)
    assert.equal(after.reconciliation.balanced, true)
    const prior = new Set(before.ledger_entries.map((e) => e.idempotency_key))
    const entries = after.ledger_entries.filter((e) => !prior.has(e.idempotency_key))
    assert.equal(
      new Set(after.ledger_entries.map((e) => e.idempotency_key)).size,
      after.ledger_entries.length,
    )
    assert.equal(entries.filter((e) => e.kind === 'settle').length, 1)
    assert.deepEqual(
      entries.filter((e) => e.kind === 'reversal').map((e) => e.reversed_delta),
      Array<number>(i).fill(1000000),
    )
    console.log(JSON.stringify({ cost, net: after.actual_spent_total, entries: entries.map((e) => e.kind) }))
  }
}

async function checkOriginal(base: Mixed, task: Task, a: GenerationAttemptView) {
  const before = await task.budget()
  const row = before.requests.find((r) => r.provider_request_id === a.providerRequestId)
  assert.ok(row?.usage_id && a.providerRequestId && a.invocationId)
  const priced = base.reverse ? a.segmentIndex === 2 : a.segmentIndex === 1
  const estimate = priced ? (a.segmentIndex === 1 ? 5000125 : 6000150) : 0
  assert.equal(before.reserved_total, estimate)
  assert.equal(row.reserved_amount, estimate)
  assert.equal(row.segment_index, a.segmentIndex)
  assert.equal(row.resolution, a.resolution)
  assert.equal(row.reservation_id !== null, priced)
  const usageId = row.usage_id
  const identity = { subjectId: a.invocationId, subjectKind: 'model_invocation', usageId }
  const detail = await base.usage(usageId, 'detail')
  assert.partialDeepStrictEqual(detail, {
    ...identity,
    receipts: [{ providerRequestId: a.providerRequestId }],
  })
  return { before, identity, priced }
}
