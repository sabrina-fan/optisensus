import assert from 'node:assert/strict'
import { databaseAdminUrl } from '@optisensus/database'
import { interleaveJmTaskWrite } from '../../../../infrastructure/database/support/jm-write-concurrency-probe.mts'
import { concurrencySegments, assertConcurrencySegmentsPreserved } from './jm-write-concurrency-fixtures.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { assertJmError } from './jm-http-flow.mts'
import { readSegmentState } from './jm-013-segment-review-fixtures.mts'
import {
  assertArtifact,
  assertLatestSettled,
  assertSubmitBlocked,
  FIRST_TWO_SEGMENTS,
  narrationBase,
  requestsOf,
  submitCurrent,
} from './jm-010-generation-api-checks.mts'
import {
  currentTask,
  GENERATION_ASYNC_MODEL_ID,
  GENERATION_ASYNC_PROFILE,
  generationResponseOf,
  lookupRequests,
  RATE_720,
  readBudget,
  refreshGeneration,
  segmentBaseOf,
  submitGeneration,
  submitOperations,
  type GenerationAttemptView,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'

async function submitLostReceipt(
  base: GenerationBase,
  expectedVersion: number,
): Promise<GenerationAttemptView> {
  const lostResponse = generationResponseOf(
    await submitGeneration(base, {
      segmentIndex: 1,
      expectedVersion,
      idempotencyKey: 'jmg-lost',
    }),
  )
  const attempt = lostResponse.attempt!
  assert.equal(lostResponse.replayed, false)
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.idempotencyKey, 'jmg-lost')
  assert.ok(attempt.invocationId && attempt.invocationId.length > 0)
  assert.ok(attempt.providerRequestId && attempt.providerRequestId.length > 0)
  assert.ok(attempt.versionId)
  assert.equal(attempt.versionNumber, 1)
  assertArtifact(attempt, { width: 720, height: 1280 })
  assert.equal(submitOperations(base), 1)
  assert.ok(lookupRequests(base) >= 1, '丢回执后应通过原授权幂等查单恢复')
  assertLatestSettled(await readBudget(base), 1, {
    resolution: '720p',
    mode: 'standard',
    estimated: RATE_720 * 5,
    measured: 80,
  })
  return attempt
}

async function assertLostReplay(
  base: GenerationBase,
  expectedVersion: number,
  attempt: GenerationAttemptView,
): Promise<void> {
  const lookupsBeforeReplay = lookupRequests(base)
  const replayed = generationResponseOf(
    await submitGeneration(base, {
      segmentIndex: 1,
      expectedVersion,
      idempotencyKey: 'jmg-lost',
    }),
  )
  assert.equal(replayed.replayed, true)
  assert.equal(replayed.attempt!.attemptId, attempt.attemptId)
  assert.equal(replayed.attempt!.invocationId, attempt.invocationId)
  assert.equal(replayed.attempt!.versionId, attempt.versionId)
  assert.equal(submitOperations(base), 1)
  assert.equal(lookupRequests(base), lookupsBeforeReplay)
  const freshReplay = generationResponseOf(
    await submitGeneration(base, {
      segmentIndex: 1,
      expectedVersion: (await currentTask(base)).version,
      idempotencyKey: 'jmg-lost',
    }),
  )
  assert.equal(freshReplay.replayed, true)
  assert.equal(freshReplay.attempt!.attemptId, attempt.attemptId)
  assert.equal(submitOperations(base), 1)
}

async function assertLostConflicts(base: GenerationBase): Promise<void> {
  assertJmError(
    await submitGeneration(base, {
      segmentIndex: 2,
      expectedVersion: (await currentTask(base)).version,
      idempotencyKey: 'jmg-lost',
    }),
    base.group,
    409,
    'JM_GENERATION_CONFLICT',
  )
  assertJmError(await submitCurrent(base, 1, 'jmg-lost-new-key'), base.group, 409, 'JM_GENERATION_CONFLICT')
  assert.equal(submitOperations(base), 1)
}

export async function runLostReceiptScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await narrationBase(env, 'lost-receipt')
  const taskBefore = await currentTask(base)
  base.models.loseNextResponseAfterCommit()
  const attempt = await submitLostReceipt(base, taskBefore.version)
  await assertLostReplay(base, taskBefore.version, attempt)
  await assertLostConflicts(base)
}

async function submitAsyncPending(base: GenerationBase): Promise<GenerationAttemptView> {
  const submitted = generationResponseOf(await submitCurrent(base, 1, 'jmg-async-one'))
  const pending = submitted.attempt!
  assert.equal(pending.status, 'pending')
  assert.equal(pending.resolution, '720p')
  assert.ok(pending.invocationId && pending.invocationId.length > 0)
  assert.ok(pending.providerRequestId && pending.providerRequestId.length > 0)
  assert.equal(pending.versionId, null)
  assert.equal(pending.artifact, null)
  assert.equal(pending.completedAt, null)
  assert.equal(submitOperations(base), 1)
  const pendingOperation = base.models.operations.find(
    (operation) => operation.kind === 'submit' && operation.invocationId === pending.invocationId,
  )
  assert.ok(pendingOperation)
  assert.equal(pendingOperation.outcome, 'pending')
  assert.equal(pendingOperation.modelId, GENERATION_ASYNC_MODEL_ID)
  const budgetPending = await readBudget(base)
  const pendingRequest = requestsOf(budgetPending, 1)[0]!
  assert.equal(pendingRequest.status, 'reserved')
  assert.equal(pendingRequest.reserved_amount, RATE_720 * 5)
  assert.equal(pendingRequest.estimated_amount, RATE_720 * 5)
  assert.equal(budgetPending.reconciliation.balanced, true)
  await assertSubmitBlocked(base, 1, 'jmg-async-dup', 409, 'JM_GENERATION_IN_PROGRESS')
  assert.equal(submitOperations(base), 1)
  return pending
}

async function refreshAsyncSuccess(
  base: GenerationBase,
  pending: GenerationAttemptView,
): Promise<GenerationAttemptView> {
  const refreshed = generationResponseOf(await refreshGeneration(base, { attemptId: pending.attemptId }))
  const succeeded = refreshed.attempt!
  assert.equal(succeeded.status, 'succeeded')
  assert.equal(succeeded.attemptId, pending.attemptId)
  assert.equal(succeeded.invocationId, pending.invocationId)
  assert.equal(succeeded.providerRequestId, pending.providerRequestId)
  assert.ok(succeeded.versionId)
  assert.equal(succeeded.versionNumber, 1)
  assert.ok(succeeded.completedAt)
  assertArtifact(succeeded, { width: 720, height: 1280 })
  assert.equal(submitOperations(base), 1)
  assert.ok(
    base.models.operations.some(
      (operation) =>
        operation.kind === 'lookup' &&
        operation.invocationId === pending.invocationId &&
        operation.outcome === 'succeeded',
    ),
    '刷新应通过已保存的供应商记录查单',
  )
  assertLatestSettled(await readBudget(base), 1, {
    resolution: '720p',
    mode: 'standard',
    estimated: RATE_720 * 5,
    measured: 80,
  })
  return succeeded
}

async function assertRefreshIdempotentAndDone(
  base: GenerationBase,
  pending: GenerationAttemptView,
  succeeded: GenerationAttemptView,
): Promise<void> {
  const lookupCountAfter = lookupRequests(base)
  const lookupOpsAfter = base.models.operations.filter((operation) => operation.kind === 'lookup').length
  const refreshAgain = generationResponseOf(await refreshGeneration(base, { attemptId: pending.attemptId }))
  assert.equal(refreshAgain.attempt!.status, 'succeeded')
  assert.equal(refreshAgain.attempt!.versionId, succeeded.versionId)
  assert.equal(refreshAgain.attempt!.versionNumber, 1)
  assert.equal(submitOperations(base), 1)
  assert.equal(lookupRequests(base), lookupCountAfter)
  assert.equal(
    base.models.operations.filter((operation) => operation.kind === 'lookup').length,
    lookupOpsAfter,
  )
  const segmentState = await readSegmentState(segmentBaseOf(base))
  assert.equal(segmentState.segments[0]!.versions.length, 1)
  assert.equal(segmentState.segments[0]!.activeVersionId, succeeded.versionId)
  await assertSubmitBlocked(base, 1, 'jmg-async-after-done', 409, 'JM_GENERATION_CONFLICT')
  assert.equal(submitOperations(base), 1)
}

export async function runAsyncRefreshScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await narrationBase(env, 'async-refresh', {
    profileKey: GENERATION_ASYNC_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
  })
  const pending = await submitAsyncPending(base)
  const succeeded = await refreshAsyncSuccess(base, pending)
  await assertRefreshIdempotentAndDone(base, pending, succeeded)
}

export async function runConcurrentActivationScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await narrationBase(env, 'concurrent-activation', {
    profileKey: GENERATION_ASYNC_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
  })
  const pending = await submitAsyncPending(base)
  const task = await currentTask(base)
  const { result } = await interleaveJmTaskWrite(
    databaseAdminUrl(env.container.adminUrl, env.space.database),
    { taskId: task.id, segments: concurrencySegments(task) },
    () => refreshAsyncSuccess(base, pending),
  )
  assertConcurrencySegmentsPreserved(await currentTask(base))
  await assertRefreshIdempotentAndDone(base, pending, result)
}
