import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  FIRST_TWO_SEGMENTS,
  narrationBase,
  requestsOf,
  submitCurrent,
} from './jm-010-generation-api-checks.mts'
import {
  currentTask,
  GENERATION_TOKENS_ONLY_MODEL_ID,
  GENERATION_TOKENS_ONLY_PROFILE,
  generationResponseOf,
  RATE_720,
  readBudget,
  refreshGeneration,
  submitGeneration,
  submitOperations,
} from './jm-010-generation-fixtures.mts'

export async function runUsageReviewScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await narrationBase(env, 'usage-review', {
    profileKey: GENERATION_TOKENS_ONLY_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
  })
  const submitted = generationResponseOf(await submitCurrent(base, 1, 'jmg-usage-review'))
  const attempt = submitted.attempt!
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.profileKey, GENERATION_TOKENS_ONLY_PROFILE)
  assert.equal(attempt.modelId, GENERATION_TOKENS_ONLY_MODEL_ID)
  assert.ok(attempt.artifact)
  assert.ok(attempt.invocationId && attempt.providerRequestId && attempt.versionId)
  const invocation = base.models.invocation(base.group.namespace, attempt.invocationId)
  assert.deepEqual(invocation?.usage, { inputTokens: 50, outputTokens: 20, totalTokens: 70 })
  assert.equal(invocation?.usage !== null && 'providerFeeMicros' in invocation.usage, false)

  const budget = await readBudget(base)
  const request = requestsOf(budget, 1)[0]!
  assert.equal(request.status, 'review_required')
  assert.equal(request.review_reason, 'measured_usage_missing:provider_fee_micros')
  assert.equal(request.reserved_amount, RATE_720 * 5)
  assert.equal(request.settled_amount, 0)
  assert.equal(request.measured_quantity, null)
  assert.equal(request.execution_id, attempt.providerRequestId)
  assert.equal(request.usage_id, `usage_${invocation?.id ?? ''}`)
  assert.notEqual(request.usage_id, attempt.attemptId)
  assert.notEqual(request.execution_id, request.usage_id)
  assert.equal(request.provider_request_id, attempt.providerRequestId)
  assert.equal(budget.reconciliation.balanced, true)
  assert.equal(
    budget.ledger_entries.some((entry) => entry.kind === 'settle' || entry.settled_delta > 0),
    false,
  )

  const refreshed = generationResponseOf(await refreshGeneration(base, { attemptId: attempt.attemptId }))
  assert.equal(refreshed.attempt!.status, 'succeeded')
  assert.equal(refreshed.attempt!.attemptId, attempt.attemptId)
  assert.equal(refreshed.attempt!.invocationId, attempt.invocationId)
  const afterRefresh = requestsOf(await readBudget(base), 1)[0]!
  assert.equal(afterRefresh.status, 'review_required')
  assert.equal(afterRefresh.settled_amount, 0)
  assert.equal(afterRefresh.execution_id, request.execution_id)
  assert.equal(afterRefresh.usage_id, request.usage_id)
  assert.equal(afterRefresh.provider_request_id, request.provider_request_id)

  const taskVersion = (await currentTask(base)).version
  const replay = generationResponseOf(
    await submitGeneration(base, {
      segmentIndex: 1,
      expectedVersion: taskVersion,
      idempotencyKey: 'jmg-usage-review',
    }),
  )
  assert.equal(replay.replayed, true)
  assert.equal(replay.attempt!.attemptId, attempt.attemptId)
  assert.equal(submitOperations(base), 1)
  const afterReplay = requestsOf(await readBudget(base), 1)[0]!
  assert.equal(afterReplay.status, 'review_required')
  assert.equal(afterReplay.settled_amount, 0)
  assert.equal(afterReplay.review_reason, 'measured_usage_missing:provider_fee_micros')
  assert.equal(afterReplay.usage_id, request.usage_id)
}
