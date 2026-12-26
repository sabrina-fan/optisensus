import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  FIRST_TWO_SEGMENTS,
  narrationBase,
  requestsOf,
  submitCurrent,
} from './support/jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  GENERATION_ASYNC_PROFILE,
  generationOf,
  getGeneration,
  RATE_720,
  readBudget,
  refreshGeneration,
  stopGeneration,
  submitOperations,
} from './support/jm-010-generation-fixtures.mts'

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'jm', label: 'JM 模型回执', media: true, models: true })
})
after(async () => {
  await env?.stop()
})

test('已取消且费用未报时保留预留，同单晚到实耗只入账一次且不改变取消结果', async () => {
  const base = await narrationBase(env, 'bill-late', {
    profileKey: GENERATION_ASYNC_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
  })
  const pending = attemptOfAttempt(await submitCurrent(base, 1, 'jmg-bill-late'))
  assert.ok(pending.invocationId && pending.providerRequestId)
  const cancelled = attemptOfAttempt(await stopGeneration(base, { reason: '合成取消' }))
  assert.equal(cancelled.status, 'cancelled')
  const held = await readBudget(base)
  const review = requestsOf(held, 1)[0]!
  assert.equal(review.status, 'review_required')
  assert.equal(review.review_reason, 'platform_usage_unknown')
  assert.equal(review.reserved_amount, RATE_720 * 5)
  assert.equal(review.measured_quantity, null)
  assert.equal(review.provider_request_id, pending.providerRequestId)
  assert.equal(
    held.ledger_entries.some((e) => e.kind === 'release' || e.kind === 'settle'),
    false,
  )
  const invocation = base.models.invocation(base.group.namespace, pending.invocationId)
  assert.ok(invocation)
  assert.equal(review.usage_id, invocation.usageId)
  invocation.usage = { inputTokens: 5, outputTokens: 2, totalTokens: 7, providerFeeMicros: 37 }
  for (const response of await Promise.all([getGeneration(base), getGeneration(base)])) {
    const generation = generationOf(response)
    assert.equal(generation.attempts[0]!.status, 'cancelled')
    assert.equal(generation.attempts[0]!.attemptId, cancelled.attemptId)
  }
  const budget = await readBudget(base)
  const billed = requestsOf(budget, 1)[0]!
  assert.equal(billed.status, 'settled')
  assert.equal(billed.usage_id, review.usage_id)
  assert.equal(billed.execution_id, pending.providerRequestId)
  assert.equal(budget.actual_spent_total, 37)
  assert.equal(budget.reserved_total, 0)
  assert.equal(budget.ledger_entries.filter((e) => e.kind === 'settle').length, 1)
  assert.equal(
    budget.ledger_entries.some((e) => e.kind === 'release'),
    false,
  )
  assert.equal(budget.reconciliation.balanced, true)
  assert.equal(submitOperations(base), 1)
})

async function failedGeneration(label: string, fee: number | null) {
  const base = await narrationBase(env, label, {
    profileKey: GENERATION_ASYNC_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
  })
  const pending = attemptOfAttempt(await submitCurrent(base, 1, `jmg-${label}`))
  assert.ok(pending.invocationId && pending.providerRequestId)
  const invocation = base.models.invocation(base.group.namespace, pending.invocationId)
  assert.ok(invocation)
  invocation.status = 'failed'
  invocation.error = { code: 'MODEL_GENERATION_OUTPUT_INVALID', retryable: false }
  invocation.completedAt = invocation.updatedAt
  if (fee === null) assert.equal(invocation.usage, null)
  else invocation.usage = { inputTokens: 3, outputTokens: 2, totalTokens: 5, providerFeeMicros: fee }
  const failed = attemptOfAttempt(await refreshGeneration(base, { attemptId: pending.attemptId }))
  assert.equal(failed.status, 'failed')
  assert.equal(generationOf(await getGeneration(base)).attempts[0]!.status, 'failed')
  const budget = await readBudget(base)
  const request = requestsOf(budget, 1)[0]!
  assert.equal(request.usage_id, invocation.usageId)
  assert.equal(request.provider_request_id, pending.providerRequestId)
  assert.equal(submitOperations(base), 1)
  return { budget, request }
}

test('生成失败仍按实收费入账，重查保留失败结果', async () => {
  const { budget, request } = await failedGeneration('bill-failed', 83)
  assert.equal(request.status, 'settled')
  assert.equal(request.measured_quantity, 83)
  assert.equal(budget.actual_spent_total, 83)
  assert.equal(budget.reserved_total, 0)
  assert.equal(budget.ledger_entries.filter((e) => e.kind === 'settle').length, 1)
  assert.equal(budget.reconciliation.balanced, true)
})

test('平台明确释放取消单时只退一次预留', async () => {
  const base = await narrationBase(env, 'bill-release', {
    profileKey: GENERATION_ASYNC_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
  })
  const pending = attemptOfAttempt(await submitCurrent(base, 1, 'jmg-bill-release'))
  assert.ok(pending.invocationId)
  const invocation = base.models.invocation(base.group.namespace, pending.invocationId)
  assert.ok(invocation)
  base.models.setUsageOverride(invocation.usageId, { state: 'released' })
  assert.equal(attemptOfAttempt(await stopGeneration(base, { reason: '合成明确释放' })).status, 'cancelled')
  await getGeneration(base)
  const budget = await readBudget(base)
  assert.equal(requestsOf(budget, 1)[0]!.status, 'cancelled')
  assert.equal(budget.reserved_total, 0)
  assert.equal(budget.actual_spent_total, 0)
  assert.equal(budget.ledger_entries.filter((e) => e.kind === 'release').length, 1)
  assert.equal(
    budget.ledger_entries.some((e) => e.kind === 'settle'),
    false,
  )
  assert.equal(budget.reconciliation.balanced, true)
})

test('失败且未报费用时查单仍保留全额预留，不以失败推断免单', async () => {
  const { budget, request } = await failedGeneration('bill-failed-unknown', null)
  assert.equal(request.status, 'review_required')
  assert.equal(request.review_reason, 'platform_usage_unknown')
  assert.equal(request.measured_quantity, null)
  assert.equal(budget.reserved_total, RATE_720 * 5)
  assert.equal(budget.actual_spent_total, 0)
  assert.equal(
    budget.ledger_entries.some((e) => e.kind === 'settle' || e.kind === 'release'),
    false,
  )
  assert.equal(budget.reconciliation.balanced, true)
})
