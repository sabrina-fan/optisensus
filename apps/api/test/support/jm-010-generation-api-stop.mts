import { assertJmError } from './jm-http-flow.mts'
import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  assertSubmitBlocked,
  FIRST_TWO_SEGMENTS,
  narrationBase,
  requestsOf,
  submitCurrent,
} from './jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  currentTask,
  GENERATION_ASYNC_PROFILE,
  GENERATION_NO_CANCEL_PROFILE,
  GENERATION_PROFILE,
  generationResponseOf,
  invocationSubmitBodies,
  lookupRequests,
  RATE_720,
  readBudget,
  refreshGeneration,
  stopGeneration,
  submitGeneration,
  submitOperations,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'

async function runStopCancelScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const cancellable = await narrationBase(env, 'stop-cancel', {
    profileKey: GENERATION_ASYNC_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
  })
  const pending = attemptOfAttempt(await submitCurrent(cancellable, 1, 'jmg-stop-cancel-one'))
  assert.equal(pending.status, 'pending')
  assert.ok(pending.invocationId)
  const invocation = cancellable.models.invocation(cancellable.group.namespace, pending.invocationId)
  assert.ok(invocation)
  // 独立的用量查单确认未收费，取消操作本身不提供计费结论。
  cancellable.models.setUsageOverride(invocation.usageId, { state: 'released' })
  const stopped = generationResponseOf(await stopGeneration(cancellable, { reason: '合成取消' }))
  assert.equal(stopped.generation.stopped, true)
  assert.equal(stopped.generation.stopReason, '合成取消')
  assert.equal(stopped.generation.activeAttemptId, null)
  const cancelled = stopped.attempt!
  assert.equal(cancelled.attemptId, pending.attemptId)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.stopRequested, true)
  assert.ok(cancelled.completedAt)
  assert.equal(
    stopped.generation.attempts.find((entry) => entry.attemptId === pending.attemptId)!.status,
    'cancelled',
  )
  const cancelOps = cancellable.models.operations.filter(
    (operation) => operation.kind === 'cancel' && operation.invocationId === pending.invocationId,
  )
  assert.equal(cancelOps.length, 1)
  assert.equal(cancelOps[0]!.outcome, 'cancelled')
  const cancelledBudget = await readBudget(cancellable)
  const cancelledRequest = requestsOf(cancelledBudget, 1)[0]!
  assert.equal(cancelledRequest.status, 'cancelled')
  assert.equal(cancelledRequest.reserved_amount, 0)
  assert.equal(cancelledRequest.settled_amount, 0)
  assert.equal(cancelledBudget.reconciliation.balanced, true)
  await assertSubmitBlocked(cancellable, 2, 'jmg-stop-cancel-two', 409, 'JM_GENERATION_STOPPED')
  assert.equal(submitOperations(cancellable), 1)
}

async function runStopNoCancelScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const noCancel = await narrationBase(env, 'stop-nocancel', {
    profileKey: GENERATION_NO_CANCEL_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
  })
  const noCancelPending = attemptOfAttempt(await submitCurrent(noCancel, 1, 'jmg-stop-nocancel-one'))
  assert.equal(noCancelPending.status, 'pending')
  const beforeStop = (await currentTask(noCancel)).version
  const firstStop = generationResponseOf(await stopGeneration(noCancel, { reason: '合成停止' }))
  assert.equal(firstStop.generation.stopped, true)
  assert.equal(firstStop.generation.stopReason, '合成停止')
  const kept = firstStop.attempt!
  assert.equal(kept.attemptId, noCancelPending.attemptId)
  assert.equal(kept.status, 'pending')
  assert.equal(kept.stopRequested, true)
  assert.equal(kept.completedAt, null)
  assert.equal(firstStop.generation.activeAttemptId, noCancelPending.attemptId)
  assert.ok(
    noCancel.models.operations.some(
      (operation) =>
        operation.kind === 'cancel' &&
        operation.invocationId === noCancelPending.invocationId &&
        operation.outcome !== 'cancelled',
    ) === false,
    '不支持取消时不应记录成功取消',
  )
  const noCancelBudget = await readBudget(noCancel)
  const reserved = requestsOf(noCancelBudget, 1)[0]!
  assert.equal(reserved.status, 'reserved')
  assert.equal(reserved.reserved_amount, RATE_720 * 5)
  assert.equal(noCancelBudget.reconciliation.balanced, true)
  const cancelCallsBefore = noCancel.models.requests.filter((request) =>
    request.path.endsWith('/cancel'),
  ).length
  await assertSubmitBlocked(noCancel, 2, 'jmg-stop-nocancel-two', 409, 'JM_GENERATION_STOPPED')
  assertJmError(
    await submitGeneration(noCancel, {
      segmentIndex: 2,
      expectedVersion: beforeStop,
      idempotencyKey: 'jmg-stop-stale-page',
    }),
    noCancel.group,
    409,
    'JM_GENERATION_STOPPED',
  )
  assert.equal(submitOperations(noCancel), 1)
  const secondStop = generationResponseOf(await stopGeneration(noCancel, {}))
  assert.equal(secondStop.generation.stopped, true)
  assert.equal(secondStop.generation.stopReason, '合成停止')
  assert.equal(
    noCancel.models.requests.filter((request) => request.path.endsWith('/cancel')).length,
    cancelCallsBefore,
    '重复停止不应重复调用供应商取消',
  )
}

async function submitTimeoutUncertain(base: GenerationBase) {
  const taskBefore = await currentTask(base)
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_UNAVAILABLE')
  const uncertain = attemptOfAttempt(
    await submitGeneration(base, {
      segmentIndex: 1,
      expectedVersion: taskBefore.version,
      idempotencyKey: 'jmg-timeout-one',
    }),
  )
  assert.equal(uncertain.status, 'uncertain')
  assert.equal(uncertain.errorCode, 'MODEL_PROVIDER_UNAVAILABLE')
  assert.ok(uncertain.errorMessage && uncertain.errorMessage.length > 0)
  assert.equal(uncertain.invocationId, null)
  assert.equal(uncertain.providerRequestId, null)
  assert.equal(uncertain.versionId, null)
  assert.equal(uncertain.artifact, null)
  assert.equal(uncertain.stopRequested, false)
  assert.equal(submitOperations(base), 1)
  assert.equal(invocationSubmitBodies(base).length, 1)
  assert.equal(invocationSubmitBodies(base)[0]!.profileKey, GENERATION_PROFILE)
  const timeoutBudget = await readBudget(base)
  const reviewRequest = requestsOf(timeoutBudget, 1)[0]!
  assert.equal(reviewRequest.status, 'review_required')
  assert.ok(reviewRequest.review_reason && reviewRequest.review_reason.length > 0)
  assert.equal(reviewRequest.reserved_amount, RATE_720 * 5)
  assert.equal(timeoutBudget.reconciliation.balanced, true)
  return uncertain
}

async function assertTimeoutUncertainStays(timeout: GenerationBase, attemptId: string): Promise<void> {
  await assertSubmitBlocked(timeout, 1, 'jmg-timeout-retry', 409, 'JM_GENERATION_IN_PROGRESS')
  assert.equal(submitOperations(timeout), 1)
  assert.equal(invocationSubmitBodies(timeout).length, 1)
  const refreshed = generationResponseOf(await refreshGeneration(timeout, { attemptId }))
  assert.equal(refreshed.attempt!.status, 'uncertain')
  assert.equal(refreshed.attempt!.errorCode, 'MODEL_PROVIDER_UNAVAILABLE')
  assert.equal(submitOperations(timeout), 1)
  assert.ok(lookupRequests(timeout) >= 1)
  const stillReview = requestsOf(await readBudget(timeout), 1)[0]!
  assert.equal(stillReview.status, 'review_required')
  const taskAfterTimeout = await currentTask(timeout)
  assert.equal(taskAfterTimeout.modelProfileKey, GENERATION_PROFILE)
  assert.equal(taskAfterTimeout.modelConfigVersion, timeout.task.modelConfigVersion)
  assert.equal(submitOperations(timeout), 1)
}

async function runTimeoutUncertainScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const timeout = await narrationBase(env, 'timeout-uncertain', { segments: FIRST_TWO_SEGMENTS })
  const uncertain = await submitTimeoutUncertain(timeout)
  await assertTimeoutUncertainStays(timeout, uncertain.attemptId)
}

async function runRateLimitedUncertainScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const limited = await narrationBase(env, 'rate-limited-uncertain', { segments: FIRST_TWO_SEGMENTS })
  const taskBefore = await currentTask(limited)
  limited.models.failNextSubmit(429, 'MODEL_RATE_LIMITED')
  const uncertain = attemptOfAttempt(
    await submitGeneration(limited, {
      segmentIndex: 1,
      expectedVersion: taskBefore.version,
      idempotencyKey: 'jmg-rate-limited-one',
    }),
  )
  assert.equal(uncertain.status, 'uncertain')
  assert.equal(uncertain.errorCode, 'MODEL_RATE_LIMITED')
  assert.equal(uncertain.invocationId, null)
  assert.equal(uncertain.versionId, null)
  assert.equal(submitOperations(limited), 1)
  const budget = await readBudget(limited)
  const request = requestsOf(budget, 1)[0]!
  assert.equal(request.status, 'review_required')
  assert.ok(request.review_reason && request.review_reason.length > 0)
  assert.equal(request.reserved_amount, RATE_720 * 5)
  assert.equal(request.settled_amount, 0)
  assert.equal(request.release_reason, null)
  assert.equal(budget.reconciliation.balanced, true)
}

export async function runStopAndTimeoutScenario(env: ApiHttpTestEnvironment): Promise<void> {
  await runStopCancelScenario(env)
  await runStopNoCancelScenario(env)
  await runTimeoutUncertainScenario(env)
  await runRateLimitedUncertainScenario(env)
}
