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
  GENERATION_ASYNC_MODEL_ID,
  GENERATION_ASYNC_PROFILE,
  generationOf,
  generationResponseOf,
  getGeneration,
  RATE_720,
  readBudget,
  refreshGeneration,
  segmentBaseOf,
  type GenerationAttemptView,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'
import { readSegmentState } from './jm-013-segment-review-fixtures.mts'
import { addWorkspaceMember, readGenerationRecord, rebaseContext } from './jm-011-recovery-fixtures.mts'

type Owner = { actorId: string; namespace: string }

type PendingScenario = {
  base: GenerationBase
  owner: Owner
  pending: GenerationAttemptView
}

type RestartState = {
  afterRestart: ReturnType<typeof generationOf>
  stillUncertain: GenerationAttemptView
  requestOffset: number
  operationOffset: number
}

type RefreshState = {
  succeeded: GenerationAttemptView
  memberRequests: GenerationBase['models']['requests']
  memberLookups: GenerationBase['models']['requests']
}

async function startPendingCase(env: ApiHttpTestEnvironment): Promise<PendingScenario> {
  const base = await narrationBase(env, 'restart-pending', {
    profileKey: GENERATION_ASYNC_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
  })
  const owner = { actorId: base.group.account.userId, namespace: base.group.namespace }
  const pending = attemptOfAttempt(await submitCurrent(base, 1, 'jmg-restart-pending'))
  assert.equal(pending.status, 'pending')
  assert.ok(pending.invocationId && pending.providerRequestId)
  assert.equal(pending.reservedAmount, RATE_720 * 5)
  const persistedPending = await readGenerationRecord(env, base.task.id, pending.attemptId)
  assert.deepEqual(persistedPending.origin, {
    ownerNamespace: owner.namespace,
    actorId: owner.actorId,
    projectId: base.project.id,
  })
  assert.equal(persistedPending.reservedAmount, RATE_720 * 5)
  assert.ok(typeof persistedPending.budgetRequestKey === 'string')
  assert.ok(typeof persistedPending.modelIdempotencyKey === 'string')
  return { base, owner, pending }
}

async function restartAndAssertUncertain(
  env: ApiHttpTestEnvironment,
  scenario: PendingScenario,
): Promise<RestartState> {
  const { base, pending } = scenario
  assert.equal(
    base.models.publish(base.group.namespace, GENERATION_ASYNC_PROFILE, {
      modelId: `${GENERATION_ASYNC_MODEL_ID}-changed`,
    }),
    2,
    '模拟重启前供应商模型配置已变更',
  )
  base.models.failNext(403, 'MODEL_AUTHORIZATION_REVOKED')
  const requestOffset = base.models.requests.length
  const operationOffset = base.models.operations.length
  await env.restart()
  rebaseContext(base, env)
  const afterRestart = generationOf(await getGeneration(base))
  const stillUncertain = afterRestart.attempts.find((attempt) => attempt.attemptId === pending.attemptId)
  assert.ok(stillUncertain)
  assert.equal(stillUncertain.status, 'uncertain')
  assert.equal(stillUncertain.errorCode, 'MODEL_AUTHORIZATION_REVOKED')
  assert.equal(stillUncertain.invocationId, pending.invocationId)
  assert.equal(stillUncertain.providerRequestId, pending.providerRequestId)
  assert.equal(stillUncertain.versionId, null)
  assert.equal(stillUncertain.artifact, null)
  assert.equal(afterRestart.activeAttemptId, pending.attemptId)
  return { afterRestart, stillUncertain, requestOffset, operationOffset }
}

async function assertLookupFailureAndReviewBudget(
  scenario: PendingScenario,
  restart: RestartState,
): Promise<void> {
  const { base, owner, pending } = scenario
  const recoveryRequests = base.models.requests.slice(restart.requestOffset)
  const failedLookup = recoveryRequests.find(
    (request) => request.method === 'GET' && request.path.includes(pending.invocationId!),
  )
  assert.ok(failedLookup, '启动恢复应按保存的供应商调用号查单')
  assert.equal(failedLookup.headers.actorId, owner.actorId)
  assert.equal(failedLookup.headers.namespace, owner.namespace)
  assert.equal(
    base.models.operations.slice(restart.operationOffset).filter((operation) => operation.kind === 'submit')
      .length,
    0,
    '结果不明时不得重投',
  )
  const reviewBudget = await readBudget(base)
  const reviewRequest = requestsOf(reviewBudget, 1)[0]!
  assert.equal(reviewRequest.status, 'review_required')
  assert.equal(reviewRequest.reserved_amount, RATE_720 * 5)
  assert.equal(reviewBudget.reconciliation.balanced, true)
}

async function refreshAsMember(
  env: ApiHttpTestEnvironment,
  scenario: PendingScenario,
  restart: RestartState,
): Promise<RefreshState> {
  const { base, pending } = scenario
  const member = await addWorkspaceMember(base, 'restart')
  const memberBase: GenerationBase = {
    ...base,
    ctx: base.ctx,
    group: { ...base.group, account: member.account },
  }
  const refreshOffset = base.models.requests.length
  const refreshed = generationResponseOf(
    await refreshGeneration(memberBase, {
      attemptId: pending.attemptId,
      expectedVersion: restart.afterRestart.taskVersion,
    }),
  )
  const succeeded = refreshed.attempt!
  assert.equal(succeeded.attemptId, pending.attemptId)
  assert.equal(succeeded.status, 'succeeded')
  assert.equal(succeeded.profileKey, GENERATION_ASYNC_PROFILE)
  assert.equal(succeeded.configVersion, 1)
  assert.equal(succeeded.modelId, GENERATION_ASYNC_MODEL_ID)
  assert.equal(succeeded.invocationId, pending.invocationId)
  assert.equal(succeeded.providerRequestId, pending.providerRequestId)
  assert.equal(succeeded.versionNumber, 1)
  assert.ok(succeeded.versionId)
  assert.ok(succeeded.artifact)
  assert.equal(succeeded.artifact.width, 720)
  assert.equal(succeeded.artifact.height, 1280)
  assert.equal(succeeded.errorCode, null)
  const memberRequests = base.models.requests.slice(refreshOffset)
  assert.ok(memberRequests.length >= 1)
  const memberLookups = memberRequests.filter(
    (request) => request.method === 'GET' && request.path.includes(pending.invocationId!),
  )
  return { succeeded, memberRequests, memberLookups }
}

function assertMemberLookupAuth(
  scenario: PendingScenario,
  restart: RestartState,
  refresh: RefreshState,
): void {
  const { base, owner, pending } = scenario
  assert.ok(refresh.memberLookups.length >= 1, '成员查单应按原调用号查询')
  for (const request of refresh.memberRequests) {
    if (request.headers.actorId !== undefined) {
      assert.equal(request.headers.actorId, owner.actorId, '查单应使用原提交授权身份')
    }
    if (request.headers.namespace !== undefined) {
      assert.equal(request.headers.namespace, owner.namespace)
    }
    if (request.claims) {
      assert.equal(request.claims.actorId, owner.actorId)
      assert.equal(request.claims.ownerNamespace, owner.namespace)
    }
    assert.ok(
      !(request.method === 'POST' && request.path === '/v1/models/invocations'),
      '查单不得重新提交新调用',
    )
  }
  for (const request of refresh.memberLookups) {
    assert.equal(request.headers.actorId, owner.actorId)
    assert.equal(request.headers.namespace, owner.namespace)
    assert.equal(request.claims?.actorId, owner.actorId)
    assert.equal(request.claims?.ownerNamespace, owner.namespace)
  }
  assert.equal(
    base.models.operations.slice(restart.operationOffset).filter((operation) => operation.kind === 'submit')
      .length,
    0,
    '查单完成不得触发新提交',
  )
  assert.ok(pending.invocationId)
}

async function assertSettledBudgetAndActiveSegment(
  scenario: PendingScenario,
  refresh: RefreshState,
): Promise<void> {
  const { base } = scenario
  const budget = await readBudget(base)
  const settled = requestsOf(budget, 1)
  assert.equal(settled.length, 1, '不得重复预留或重复扣费')
  assert.equal(settled[0]!.status, 'settled')
  assert.equal(settled[0]!.settled_amount, 80)
  assert.equal(settled[0]!.reserved_amount, 0)
  assert.equal(budget.actual_spent_total, 80)
  assert.equal(budget.reconciliation.balanced, true)
  const segments = await readSegmentState(segmentBaseOf(base))
  assert.equal(segments.segments[0]!.activeVersionId, refresh.succeeded.versionId)
  assert.equal(segments.segments[0]!.versionNumber, 1)
}

export async function assertRestartPendingRecovery(env: ApiHttpTestEnvironment): Promise<void> {
  const scenario = await startPendingCase(env)
  const restart = await restartAndAssertUncertain(env, scenario)
  await assertLookupFailureAndReviewBudget(scenario, restart)
  const refresh = await refreshAsMember(env, scenario, restart)
  assertMemberLookupAuth(scenario, restart, refresh)
  await assertSettledBudgetAndActiveSegment(scenario, refresh)
}
