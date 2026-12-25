import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  FIRST_TWO_SEGMENTS,
  narrationBase,
  requestsOf,
  submitCurrent,
} from './jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  generationOf,
  generationResponseOf,
  getGeneration,
  RATE_720,
  readBudget,
  segmentBaseOf,
  stopGeneration,
  type GenerationAttemptView,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'
import { assertJmError } from './jm-http-flow.mts'
import { readSegmentState } from './jm-013-segment-review-fixtures.mts'
import { mutateGenerationRecord, rebaseContext, reservedAmountOf } from './jm-011-recovery-fixtures.mts'

type ResumeCase = {
  base: GenerationBase
  failed: GenerationAttemptView
  idempotencyKey: string
  profileKey: string
  modelId: string
}

type ResumeRestart = {
  succeeded: GenerationAttemptView
  requestOffset: number
  operationOffset: number
}

type StoppedCase = {
  base: GenerationBase
  failed: GenerationAttemptView
}

type StoppedRestart = {
  resolved: GenerationAttemptView
  stopRequestOffset: number
  stopOperationOffset: number
}

async function markSubmitting(
  env: ApiHttpTestEnvironment,
  taskId: string,
  attemptId: string,
): Promise<Record<string, unknown>> {
  return mutateGenerationRecord(env, taskId, attemptId, (record) => ({
    ...record,
    status: 'submitting',
    errorCode: null,
    errorMessage: null,
    completedAt: null,
  }))
}

async function prepareResumeCase(env: ApiHttpTestEnvironment): Promise<ResumeCase> {
  const base = await narrationBase(env, 'resume-submitting', {
    segments: FIRST_TWO_SEGMENTS,
  })
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_UNAVAILABLE')
  const failed = attemptOfAttempt(await submitCurrent(base, 1, 'jmg-resume-submit'))
  assert.equal(failed.status, 'uncertain')
  assert.equal(failed.invocationId, null)
  const submitting = await markSubmitting(env, base.task.id, failed.attemptId)
  const idempotencyKey = submitting.modelIdempotencyKey as string
  const profileKey = submitting.profileKey as string
  const modelId = submitting.modelId as string
  assert.ok(typeof idempotencyKey === 'string')
  assert.equal(profileKey, base.profileKey)
  assert.equal(modelId, base.modelId)
  assert.deepEqual(submitting.origin, {
    ownerNamespace: base.group.namespace,
    actorId: base.group.account.userId,
    projectId: base.project.id,
  })
  assert.equal(submitting.reservedAmount, RATE_720 * 5)
  return { base, failed, idempotencyKey, profileKey, modelId }
}

async function restartAndAssertResumed(
  env: ApiHttpTestEnvironment,
  scenario: ResumeCase,
): Promise<ResumeRestart> {
  const { base, failed } = scenario
  const requestOffset = base.models.requests.length
  const operationOffset = base.models.operations.length
  await env.restart()
  rebaseContext(base, env)
  const resumed = generationOf(await getGeneration(base))
  const succeeded = resumed.attempts.find((attempt) => attempt.attemptId === failed.attemptId)
  assert.ok(succeeded)
  assert.equal(succeeded.status, 'succeeded')
  assert.equal(succeeded.versionNumber, 1)
  assert.ok(succeeded.versionId)
  assert.ok(succeeded.artifact)
  assert.equal(succeeded.profileKey, base.profileKey)
  assert.equal(succeeded.modelId, base.modelId)
  return { succeeded, requestOffset, operationOffset }
}

function assertResumeLookup(scenario: ResumeCase, restart: ResumeRestart): void {
  const { base, idempotencyKey, profileKey } = scenario
  const recoveryRequests = base.models.requests.slice(restart.requestOffset)
  const lookup = recoveryRequests.find(
    (request) => request.method === 'GET' && request.path.endsWith('/invocations/lookup'),
  )
  assert.ok(lookup, '中断提交应先按原幂等键与授权查单确认未受理')
  assert.ok(lookup.search.includes(encodeURIComponent(idempotencyKey)))
  assert.equal(lookup.headers.actorId, base.group.account.userId)
  assert.equal(lookup.headers.namespace, base.group.namespace)
  const resubmits = recoveryRequests.filter(
    (request) => request.method === 'POST' && request.path === '/v1/models/invocations',
  )
  assert.equal(resubmits.length, 1)
  const body = resubmits[0]!.body as Record<string, unknown>
  assert.equal(body.idempotencyKey, idempotencyKey)
  assert.equal(body.profileKey, profileKey)
  assert.equal(resubmits[0]!.claims?.actorId, base.group.account.userId)
  assert.equal(resubmits[0]!.claims?.ownerNamespace, base.group.namespace)
}

async function assertResumedInvocationAndBudget(scenario: ResumeCase, restart: ResumeRestart): Promise<void> {
  const { base, idempotencyKey, modelId, failed } = scenario
  const { succeeded } = restart
  assert.equal(
    base.models.operations.slice(restart.operationOffset).filter((operation) => operation.kind === 'submit')
      .length,
    1,
  )
  assert.ok(succeeded.invocationId, '续投成功响应应包含供应商调用号')
  const invocation = base.models.invocation(base.group.namespace, succeeded.invocationId)
  assert.ok(invocation, '续投应使用原幂等键创建唯一调用')
  assert.equal(invocation.idempotencyKey, idempotencyKey)
  assert.equal(invocation.modelId, modelId)
  assert.equal(invocation.actorId, base.group.account.userId)
  const budget = await readBudget(base)
  const requests = requestsOf(budget, 1)
  assert.equal(requests.length, 1)
  assert.equal(requests[0]!.status, 'settled')
  assert.equal(requests[0]!.settled_amount, 80)
  assert.equal(budget.actual_spent_total, 80)
  assert.equal(budget.reconciliation.balanced, true)
  const segments = await readSegmentState(segmentBaseOf(base))
  const activeAfterResume = segments.segments[0]!.versions.find(
    (version) => version.versionId === succeeded.versionId,
  )
  assert.ok(activeAfterResume, '续投成片应成为当前版本')
  assert.equal(activeAfterResume.sha256, succeeded.artifact!.digest)
  assert.equal(failed.status, 'uncertain')
}

export async function assertSubmittingResumeRecovery(env: ApiHttpTestEnvironment): Promise<void> {
  const scenario = await prepareResumeCase(env)
  const restart = await restartAndAssertResumed(env, scenario)
  assertResumeLookup(scenario, restart)
  await assertResumedInvocationAndBudget(scenario, restart)
}

async function prepareStoppedCase(env: ApiHttpTestEnvironment): Promise<StoppedCase> {
  const base = await narrationBase(env, 'stopped-submitting', {
    segments: FIRST_TWO_SEGMENTS,
  })
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_UNAVAILABLE')
  const failed = attemptOfAttempt(await submitCurrent(base, 1, 'jmg-stop-submitting'))
  assert.equal(failed.status, 'uncertain')
  await markSubmitting(env, base.task.id, failed.attemptId)
  const stoppedResponse = generationResponseOf(await stopGeneration(base, { reason: '中断后停止' }))
  assert.equal(stoppedResponse.generation.stopped, true)
  assert.equal(stoppedResponse.attempt?.status, 'submitting')
  assert.equal(stoppedResponse.attempt?.stopRequested, true)
  assert.equal(stoppedResponse.attempt?.invocationId, null)
  return { base, failed }
}

async function restartAndAssertStopped(
  env: ApiHttpTestEnvironment,
  scenario: StoppedCase,
): Promise<StoppedRestart> {
  const { base, failed } = scenario
  const stopRequestOffset = base.models.requests.length
  const stopOperationOffset = base.models.operations.length
  await env.restart()
  rebaseContext(base, env)
  const stoppedAfter = generationOf(await getGeneration(base))
  const resolved = stoppedAfter.attempts.find((attempt) => attempt.attemptId === failed.attemptId)
  assert.ok(resolved)
  assert.equal(resolved.status, 'stopped')
  assert.equal(resolved.errorCode, 'JM_GENERATION_STOPPED')
  assert.equal(resolved.stopRequested, true)
  assert.equal(resolved.versionId, null)
  assert.equal(resolved.artifact, null)
  assert.equal(stoppedAfter.stopped, true)
  assert.equal(stoppedAfter.activeAttemptId, null)
  assert.equal(reservedAmountOf(resolved), RATE_720 * 5)
  return { resolved, stopRequestOffset, stopOperationOffset }
}

async function assertStoppedLookupAndBudget(scenario: StoppedCase, restart: StoppedRestart): Promise<void> {
  const { base } = scenario
  const stopRecoveryRequests = base.models.requests.slice(restart.stopRequestOffset)
  const stopLookup = stopRecoveryRequests.find(
    (request) => request.method === 'GET' && request.path.endsWith('/invocations/lookup'),
  )
  assert.ok(stopLookup, '停止后的中断提交须原授权确认未受理')
  assert.equal(stopLookup.headers.actorId, base.group.account.userId)
  assert.equal(
    base.models.operations
      .slice(restart.stopOperationOffset)
      .filter((operation) => operation.kind === 'submit').length,
    0,
    '停止后不得续投',
  )
  const stoppedBudget = await readBudget(base)
  const cancelled = requestsOf(stoppedBudget, 1)
  assert.equal(cancelled.length, 1)
  assert.equal(cancelled[0]!.status, 'cancelled')
  assert.equal(cancelled[0]!.reserved_amount, 0)
  assert.equal(cancelled[0]!.settled_amount, 0)
  assert.equal(stoppedBudget.reconciliation.balanced, true)
}

export async function assertStoppedSubmittingRecovery(env: ApiHttpTestEnvironment): Promise<void> {
  const scenario = await prepareStoppedCase(env)
  const restart = await restartAndAssertStopped(env, scenario)
  await assertStoppedLookupAndBudget(scenario, restart)
  assertJmError(
    await submitCurrent(scenario.base, 2, 'jmg-after-stopped-submit'),
    scenario.base.group,
    409,
    'JM_GENERATION_STOPPED',
  )
}
