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
  readBudget,
  refreshGeneration,
  submitOperations,
} from './support/jm-010-generation-fixtures.mts'

import { mutateGenerationRecord } from './support/jm-011-recovery-fixtures.mts'

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'jm', label: 'JM 模型回执', media: true, models: true })
})
after(async () => {
  await env?.stop()
})

async function startAttempt(label: string) {
  const base = await narrationBase(env, label, {
    profileKey: GENERATION_ASYNC_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
  })
  const pending = attemptOfAttempt(await submitCurrent(base, 1, `jmg-${label}`))
  assert.ok(pending.invocationId && pending.providerRequestId)
  const invocation = base.models.invocation(base.group.namespace, pending.invocationId)
  assert.ok(invocation)
  return { base, pending, invocation }
}

test('结果不明再补实耗，执行号始终绑定供应商原单，重查只结算一次', async () => {
  const { base, pending, invocation } = await startAttempt('qa71-late')
  invocation.status = 'unknown'
  const query = { attemptId: pending.attemptId }
  assert.equal(attemptOfAttempt(await refreshGeneration(base, query)).status, 'uncertain')
  const held = await readBudget(base)
  const review = requestsOf(held, 1)[0]!
  assert.equal(review.status, 'review_required')
  assert.equal(held.actual_spent_total, 0)
  assert.ok(held.reserved_total > 0)
  invocation.status = 'failed'
  invocation.error = { code: 'MODEL_GENERATION_OUTPUT_INVALID', retryable: false }
  invocation.completedAt = invocation.updatedAt
  invocation.usage = { inputTokens: 3, outputTokens: 2, totalTokens: 5, providerFeeMicros: 37 }
  assert.equal(attemptOfAttempt(await refreshGeneration(base, query)).status, 'failed')
  for (const response of await Promise.all([getGeneration(base), getGeneration(base)])) {
    assert.equal(generationOf(response).attempts[0]!.status, 'failed')
  }
  const budget = await readBudget(base)
  const billed = requestsOf(budget, 1)[0]!
  assert.deepEqual(
    [review.execution_id, billed.status, billed.review_reason],
    [pending.providerRequestId, 'settled', null],
  )
  assert.equal(billed.execution_id, pending.providerRequestId)
  assert.equal(billed.usage_id, invocation.usageId)
  assert.equal(budget.actual_spent_total, 37)
  assert.equal(budget.reserved_total, 0)
  assert.equal(budget.ledger_entries.filter((e) => e.kind === 'settle').length, 1)
  assert.equal(budget.reconciliation.balanced, true)
  assert.equal(submitOperations(base), 1)
})

async function missingProvider(label: string) {
  const { base, pending, invocation } = await startAttempt(label)
  await mutateGenerationRecord(env, base.task.id, pending.attemptId, (record) => ({
    ...record,
    providerRequestId: null,
  }))
  invocation.providerRequestId = null
  invocation.status = 'failed'
  invocation.error = { code: 'MODEL_GENERATION_OUTPUT_INVALID', retryable: false }
  invocation.completedAt = invocation.updatedAt
  assert.equal(
    attemptOfAttempt(await refreshGeneration(base, { attemptId: pending.attemptId })).status,
    'failed',
  )
  return { base, pending, invocation }
}

test('终态缺供应商号先保留预留，原调用后补单号和费用才结算', async () => {
  const { base, pending, invocation } = await missingProvider('qa71-missing')
  const held = await readBudget(base)
  const review = requestsOf(held, 1)[0]!
  assert.equal(review.status, 'review_required')
  assert.equal(review.usage_id, invocation.usageId)
  assert.ok(held.reserved_total > 0)
  assert.equal(held.actual_spent_total, 0)
  invocation.usage = { inputTokens: 3, outputTokens: 2, totalTokens: 5, providerFeeMicros: 39 }
  generationOf(await getGeneration(base))
  const unverified = await readBudget(base)
  assert.equal(requestsOf(unverified, 1)[0]!.execution_id, null)
  assert.equal(unverified.reserved_total, held.reserved_total)
  invocation.providerRequestId = pending.providerRequestId
  generationOf(await getGeneration(base))
  const budget = await readBudget(base)
  const billed = requestsOf(budget, 1)[0]!
  assert.deepEqual([review.execution_id, billed.status, billed.review_reason], [null, 'settled', null])
  assert.equal(billed.execution_id, pending.providerRequestId)
  assert.equal(billed.provider_request_id, pending.providerRequestId)
  assert.equal(budget.actual_spent_total, 39)
  assert.equal(budget.ledger_entries.filter((e) => e.kind === 'settle').length, 1)
  assert.equal(submitOperations(base), 1)
})

test('旧待核意图重放不将调用号写进空执行号，冲突回执不扣不退', async () => {
  const { base, pending, invocation } = await startAttempt('qa71-replay')
  await mutateGenerationRecord(env, base.task.id, pending.attemptId, (record) => ({
    ...record,
    status: 'uncertain',
    budgetIntent: {
      kind: 'review',
      reason: 'uncertain_invalid_output',
      providerRequestId: pending.providerRequestId,
      executionId: pending.invocationId,
      usageId: invocation.usageId,
    },
  }))
  generationOf(await getGeneration(base))
  const held = await readBudget(base)
  const review = requestsOf(held, 1)[0]!
  assert.equal(review.status, 'review_required')
  assert.notEqual(review.execution_id, pending.invocationId)
  invocation.status = 'failed'
  invocation.providerRequestId = 'provider-other'
  invocation.error = { code: 'MODEL_GENERATION_OUTPUT_INVALID', retryable: false }
  invocation.completedAt = invocation.updatedAt
  invocation.usage = { inputTokens: 3, outputTokens: 2, totalTokens: 5, providerFeeMicros: 39 }
  const attempt = attemptOfAttempt(await refreshGeneration(base, { attemptId: pending.attemptId }))
  assert.equal(attempt.providerRequestId, pending.providerRequestId)
  const budget = await readBudget(base)
  const request = requestsOf(budget, 1)[0]!
  assert.equal(request.review_reason, 'usage_reference_mismatch')
  assert.equal(budget.actual_spent_total, 0)
  assert.equal(budget.reserved_total, held.reserved_total)
  assert.equal(
    budget.ledger_entries.some((entry) => entry.kind === 'settle' || entry.kind === 'release'),
    false,
  )
  assert.equal(submitOperations(base), 1)
})

test('已补单号但费用仍未知，另一供应商单号的释放不能退回原预留', async () => {
  const { base, pending, invocation } = await missingProvider('qa71-release')
  invocation.providerRequestId = pending.providerRequestId
  generationOf(await getGeneration(base))
  const held = await readBudget(base)
  assert.equal(requestsOf(held, 1)[0]!.execution_id, pending.providerRequestId)
  invocation.providerRequestId = 'provider-other'
  invocation.usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, providerFeeMicros: 0 }
  base.models.setUsageOverride(invocation.usageId, { state: 'released' })
  generationOf(await getGeneration(base))
  const budget = await readBudget(base)
  assert.equal(requestsOf(budget, 1)[0]!.review_reason, 'usage_reference_mismatch')
  assert.equal(budget.reserved_total, held.reserved_total)
  assert.equal(budget.actual_spent_total, 0)
  assert.equal(
    budget.ledger_entries.some((entry) => entry.kind === 'release'),
    false,
  )
})
