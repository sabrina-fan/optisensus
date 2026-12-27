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
  RATE_480,
  RATE_720,
  readBudget,
  refreshGeneration,
  stopGeneration,
  submitOperations,
  type GenerationAttemptView,
  type GenerationBase,
  type GenerationView,
} from './jm-010-generation-fixtures.mts'
import type { BudgetRequestView, BudgetView } from './jm-009-http-fixtures.mts'
import { realUsageIdOf, seedJmPricingRules } from './jm-009-http-fixtures.mts'
import { setBudget, type NarrationBase } from './jm-http-narration-fixtures.mts'
import { taskOf, updateTask } from './jm-http-flow.mts'
import { readGenerationRecord, rebaseContext } from './jm-011-recovery-fixtures.mts'

const FAILED_MODEL_ID = `${GENERATION_ASYNC_MODEL_ID}-generation-text`
const FAILED_REASON = 'MODEL_GENERATION_OUTPUT_INVALID'
const CANCELLED_REASON = 'JM_GENERATION_CANCELLED'
const RESERVED_AMOUNT = RATE_720 * 5
const MEASURED_AMOUNT = 80

type Prep = {
  base: GenerationBase
  attempt: GenerationAttemptView
}

type Intent = {
  kind: string
  invocationId: string
  providerRequestId: string | null
  usageId: string
  releaseKind: string
  reason: string
}

function attemptOf(generation: GenerationView, attemptId: string): GenerationAttemptView {
  const found = generation.attempts.find((attempt) => attempt.attemptId === attemptId)
  assert.ok(found, `未找到生成记录 ${attemptId}`)
  return found
}

function singleRequest(budget: BudgetView, segmentIndex: number): BudgetRequestView {
  const requests = requestsOf(budget, segmentIndex)
  assert.equal(requests.length, 1, '同一分段不得重复预留')
  return requests[0]!
}

async function readIntent(
  env: ApiHttpTestEnvironment,
  base: GenerationBase,
  attemptId: string,
): Promise<Intent> {
  const record = await readGenerationRecord(env, base.task.id, attemptId)
  const raw = record.budgetIntent
  assert.ok(raw && typeof raw === 'object', '终态账务意图应持久化')
  return raw as Intent
}

async function assertIntentCleared(
  env: ApiHttpTestEnvironment,
  base: GenerationBase,
  attemptId: string,
): Promise<void> {
  const record = await readGenerationRecord(env, base.task.id, attemptId)
  assert.equal(record.budgetIntent, null, '恢复闭合后应清除持久化账务意图')
}

async function assertRetainedIntent(
  env: ApiHttpTestEnvironment,
  base: GenerationBase,
  attempt: GenerationAttemptView,
  releaseKind: string,
  reason: string,
): Promise<Intent> {
  const intent = await readIntent(env, base, attempt.attemptId)
  assert.equal(intent.kind, 'platform')
  assert.equal(intent.invocationId, attempt.invocationId)
  assert.equal(intent.providerRequestId, attempt.providerRequestId)
  assert.equal(intent.usageId, realUsageIdOf(attempt))
  assert.equal(intent.releaseKind, releaseKind)
  assert.equal(intent.reason, reason)
  return intent
}

function ledgerCount(budget: BudgetView, kind: string): number {
  return budget.ledger_entries.filter((entry) => entry.kind === kind).length
}

async function assertReviewPendingBudget(base: GenerationBase): Promise<void> {
  const budget = await readBudget(base)
  const request = singleRequest(budget, 1)
  assert.equal(request.status, 'review_required')
  assert.equal(request.reserved_amount, RESERVED_AMOUNT)
  assert.equal(request.settled_amount, 0)
  assert.equal(budget.reserved_total, RESERVED_AMOUNT)
  assert.equal(budget.actual_spent_total, 0)
  assert.equal(budget.reconciliation.balanced, true)
  assert.equal(ledgerCount(budget, 'reserve'), 1)
  assert.equal(ledgerCount(budget, 'settle'), 0)
  assert.equal(ledgerCount(budget, 'release'), 0)
}

function assertSettledBudget(budget: BudgetView, attempt: GenerationAttemptView): void {
  const request = singleRequest(budget, 1)
  assert.equal(request.status, 'settled')
  assert.equal(request.reserved_amount, 0)
  assert.equal(request.settled_amount, MEASURED_AMOUNT)
  assert.equal(request.measured_quantity, MEASURED_AMOUNT)
  assert.equal(request.execution_id, attempt.providerRequestId)
  assert.equal(request.usage_id, realUsageIdOf(attempt))
  assert.equal(request.provider_request_id, attempt.providerRequestId)
  assert.equal(budget.reserved_total, 0)
  assert.equal(budget.actual_spent_total, MEASURED_AMOUNT)
  assert.equal(budget.reconciliation.balanced, true)
  assert.equal(ledgerCount(budget, 'reserve'), 1)
  assert.equal(ledgerCount(budget, 'settle'), 1)
  assert.equal(ledgerCount(budget, 'release'), 0)
}

function assertReleasedBudget(budget: BudgetView, releaseKind: string, reason: string): void {
  const request = singleRequest(budget, 1)
  assert.equal(request.status, releaseKind === 'cancelled' ? 'cancelled' : 'released')
  assert.equal(request.reserved_amount, 0)
  assert.equal(request.settled_amount, 0)
  assert.equal(request.release_reason, reason)
  assert.equal(budget.reserved_total, 0)
  assert.equal(budget.actual_spent_total, 0)
  assert.equal(budget.reconciliation.balanced, true)
  assert.equal(ledgerCount(budget, 'reserve'), 1)
  assert.equal(ledgerCount(budget, 'release'), 1)
  assert.equal(ledgerCount(budget, 'settle'), 0)
}

function usageDetailRequests(base: GenerationBase, offset: number) {
  return base.models.requests
    .slice(offset)
    .filter(
      (request) =>
        request.method === 'GET' && request.path.includes('/v1/usage/') && request.path.endsWith('/detail'),
    )
}

function assertOwnerUsageAuth(base: GenerationBase, requests: ReturnType<typeof usageDetailRequests>): void {
  assert.ok(requests.length >= 1, '恢复应按真实 usageId 查询平台明细')
  for (const request of requests) {
    assert.equal(request.headers.actorId, base.group.account.userId)
    assert.equal(request.headers.namespace, base.group.namespace)
    assert.equal(request.claims?.actorId, base.group.account.userId)
    assert.equal(request.claims?.ownerNamespace, base.group.namespace)
  }
}

function assertNoNewSubmits(base: GenerationBase, operationOffset: number): void {
  assert.equal(
    base.models.operations.slice(operationOffset).filter((operation) => operation.kind === 'submit').length,
    0,
    '恢复不得重新提交生成调用',
  )
}

async function prepareRetainedSettlement(
  env: ApiHttpTestEnvironment,
  base: GenerationBase,
  idempotencyKey: string,
): Promise<GenerationAttemptView> {
  const attempt = attemptOfAttempt(await submitCurrent(base, 1, idempotencyKey))
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.versionNumber, 1)
  await assertRetainedIntent(env, base, attempt, 'released', 'succeeded')
  await assertReviewPendingBudget(base)
  return attempt
}

export async function assertSettlementRetryRecovery(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await narrationBase(env, 'budget-settle-retry', { segments: FIRST_TWO_SEGMENTS })
  base.models.failNextUsageDetail(503, 'USAGE_DETAIL_UNAVAILABLE')
  const attempt = await prepareRetainedSettlement(env, base, 'jmg-budget-settle-retry')
  const requestOffset = base.models.requests.length
  base.models.failNextUsageDetail(503, 'USAGE_DETAIL_UNAVAILABLE')
  const still = generationOf(await getGeneration(base))
  assert.equal(attemptOf(still, attempt.attemptId).status, 'succeeded')
  await assertReviewPendingBudget(base)
  await assertRetainedIntent(env, base, attempt, 'released', 'succeeded')
  const recovered = generationOf(await getGeneration(base))
  assert.equal(attemptOf(recovered, attempt.attemptId).status, 'succeeded')
  const budget = await readBudget(base)
  assertSettledBudget(budget, attempt)
  await assertIntentCleared(env, base, attempt.attemptId)
  assert.equal(submitOperations(base), 1)
  const details = usageDetailRequests(base, requestOffset)
  assert.equal(details.length, 2)
  assertOwnerUsageAuth(base, details)
  const snapshot = JSON.stringify(budget)
  await getGeneration(base)
  assert.equal(JSON.stringify(await readBudget(base)), snapshot)
  assert.equal(submitOperations(base), 1)
}

async function restartWithRetainedSettlement(env: ApiHttpTestEnvironment, base: GenerationBase) {
  // 旧进程的周期扫描也会查明细，故障必须覆盖到它退出。
  const hold = base.models.holdNextModelDetail(base.group.namespace)
  try {
    const attempt = await prepareRetainedSettlement(env, base, 'jmg-budget-settle-restart')
    assert.equal(hold.usageId, realUsageIdOf(attempt))
    const operationOffset = base.models.operations.length
    const requestOffset = base.models.requests.length
    let restartOffset: number | undefined
    await env.restart(() => {
      restartOffset = base.models.requests.length
      hold.release()
    })
    assert.ok(restartOffset !== undefined)
    return { attempt, operationOffset, requestOffset, restartOffset }
  } finally {
    hold.release()
  }
}

export async function assertSettlementRestartRecovery(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await narrationBase(env, 'budget-settle-restart', { segments: FIRST_TWO_SEGMENTS })
  const { attempt, operationOffset, requestOffset, restartOffset } = await restartWithRetainedSettlement(
    env,
    base,
  )
  rebaseContext(base, env)
  const recovered = generationOf(await getGeneration(base))
  assert.equal(attemptOf(recovered, attempt.attemptId).status, 'succeeded')
  const budget = await readBudget(base)
  assertSettledBudget(budget, attempt)
  await assertIntentCleared(env, base, attempt.attemptId)
  assert.equal(submitOperations(base), 1)
  assertNoNewSubmits(base, operationOffset)
  assertOwnerUsageAuth(base, usageDetailRequests(base, requestOffset))
  const details = usageDetailRequests(base, restartOffset)
  assert.ok(details.length > 0, '新进程必须查回原用量明细')
  for (const detail of details) assert.equal(detail.path, `/v1/usage/${realUsageIdOf(attempt)}/detail`)
  const snapshot = JSON.stringify(budget)
  await getGeneration(base)
  assert.equal(JSON.stringify(await readBudget(base)), snapshot)
  assert.equal(submitOperations(base), 1)
}

function failedModelBase(base: GenerationBase): NarrationBase {
  return {
    ctx: base.ctx,
    group: base.group,
    project: base.project,
    simulator: base.models,
  }
}

async function syncTaskModelConfig(base: GenerationBase): Promise<void> {
  const current = base.task
  const response = await updateTask(base.ctx, base.group, base.project.id, current.id, {
    name: current.name,
    script: current.script,
    scene: current.scene,
    speed: current.speed,
    budget: current.budget,
    expectedVersion: current.version,
    modelProfileKey: GENERATION_ASYNC_PROFILE,
    modelParameters: current.modelParameters,
  })
  const updated = taskOf(response, 200)
  assert.equal(updated.modelConfigVersion, 2)
  base.task = updated
}

async function prepareFailedRetained(
  env: ApiHttpTestEnvironment,
  label: string,
  idempotencyKey: string,
): Promise<Prep> {
  const base = await narrationBase(env, label, {
    profileKey: GENERATION_ASYNC_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
    pricing: false,
  })
  assert.equal(
    base.models.publish(base.group.namespace, GENERATION_ASYNC_PROFILE, { modelId: FAILED_MODEL_ID }),
    2,
  )
  base.modelId = FAILED_MODEL_ID
  await syncTaskModelConfig(base)
  await setBudget(base.ctx, base.group, FAILED_MODEL_ID, 'provider_fee_micros', 5_000_000)
  await seedJmPricingRules(failedModelBase(base), {
    rate720: RATE_720,
    rate480: RATE_480,
    model: FAILED_MODEL_ID,
  })
  const pending = attemptOfAttempt(await submitCurrent(base, 1, idempotencyKey))
  assert.equal(pending.status, 'pending')
  assert.ok(pending.invocationId)
  // 模拟供应商确认本次失败未收费，避免沿用生成失败夹具中的实收费用。
  const invocation = base.models.invocation(base.group.namespace, pending.invocationId)
  assert.ok(invocation)
  invocation.status = 'failed'
  invocation.error = { code: FAILED_REASON, retryable: false }
  invocation.completedAt = invocation.updatedAt
  assert.equal(invocation.usage, null)
  base.models.setUsageOverride(invocation.usageId, { state: 'released' })
  base.models.failNextUsageDetail(503, 'USAGE_DETAIL_UNAVAILABLE')
  const failed = attemptOfAttempt(await refreshGeneration(base, { attemptId: pending.attemptId }))
  assert.equal(failed.status, 'failed')
  assert.equal(failed.errorCode, FAILED_REASON)
  assert.equal(failed.versionId, null)
  await assertRetainedIntent(env, base, failed, 'released', FAILED_REASON)
  await assertReviewPendingBudget(base)
  return { base, attempt: failed }
}

export async function assertFailedReleaseRestartRecovery(env: ApiHttpTestEnvironment): Promise<void> {
  const { base, attempt } = await prepareFailedRetained(
    env,
    'budget-failed-restart',
    'jmg-budget-failed-restart',
  )
  const operationOffset = base.models.operations.length
  const requestOffset = base.models.requests.length
  await env.restart()
  rebaseContext(base, env)
  const recovered = generationOf(await getGeneration(base))
  const recoveredAttempt = attemptOf(recovered, attempt.attemptId)
  assert.equal(recoveredAttempt.status, 'failed')
  assert.equal(recoveredAttempt.errorCode, FAILED_REASON)
  const budget = await readBudget(base)
  assertReleasedBudget(budget, 'released', FAILED_REASON)
  await assertIntentCleared(env, base, attempt.attemptId)
  assert.equal(submitOperations(base), 1)
  assertNoNewSubmits(base, operationOffset)
  assertOwnerUsageAuth(base, usageDetailRequests(base, requestOffset))
  const snapshot = JSON.stringify(budget)
  await getGeneration(base)
  assert.equal(JSON.stringify(await readBudget(base)), snapshot)
  assert.equal(submitOperations(base), 1)
}

export async function assertCancelledConcurrentRecovery(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await narrationBase(env, 'budget-cancel-concurrent', {
    profileKey: GENERATION_ASYNC_PROFILE,
    segments: FIRST_TWO_SEGMENTS,
  })
  const pending = attemptOfAttempt(await submitCurrent(base, 1, 'jmg-budget-cancel-concurrent'))
  assert.equal(pending.status, 'pending')
  // 用量服务明确未收费，但首次查明细会失败。
  base.models.setUsageOverride(realUsageIdOf(pending), { state: 'released' })
  base.models.failNextUsageDetail(503, 'USAGE_DETAIL_UNAVAILABLE')
  const stopped = generationResponseOf(await stopGeneration(base, { reason: '合成预算取消恢复' }))
  const cancelled = stopped.attempt
  assert.ok(cancelled)
  assert.equal(cancelled.attemptId, pending.attemptId)
  assert.equal(cancelled.status, 'cancelled')
  await assertRetainedIntent(env, base, cancelled, 'cancelled', CANCELLED_REASON)
  await assertReviewPendingBudget(base)
  const operationOffset = base.models.operations.length
  const requestOffset = base.models.requests.length
  const responses = await Promise.all(Array.from({ length: 5 }, () => getGeneration(base)))
  for (const response of responses) {
    const generation = generationOf(response)
    assert.equal(attemptOf(generation, pending.attemptId).status, 'cancelled')
  }
  const budget = await readBudget(base)
  assertReleasedBudget(budget, 'cancelled', CANCELLED_REASON)
  await assertIntentCleared(env, base, pending.attemptId)
  assert.equal(submitOperations(base), 1)
  assertNoNewSubmits(base, operationOffset)
  assertOwnerUsageAuth(base, usageDetailRequests(base, requestOffset))
  const snapshot = JSON.stringify(budget)
  await getGeneration(base)
  assert.equal(JSON.stringify(await readBudget(base)), snapshot)
  assert.equal(submitOperations(base), 1)
}
