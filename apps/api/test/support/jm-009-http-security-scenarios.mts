import assert from 'node:assert/strict'
import { assertJmError } from './jm-http-flow.mts'
import type { NarrationBase } from './jm-http-narration-fixtures.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  openingIdFor,
} from './permissions-http-flow.mts'
import {
  applyBudgetLibrary,
  budgetOf,
  createBudgetTask,
  getBudget,
  markBudgetReview,
  realUsageIdOf,
  releaseBudget,
  reserveBudget,
  reverseBudget,
  seedJmPricingRules,
  setTwoTenSecondSegments,
  settleBudget,
  submitBudgetGeneration,
} from './jm-009-http-fixtures.mts'
import { assertInProgressReleaseBlocked, assertReleaseSubmitRace } from './jm-009-http-security-race.mts'

type Member = Awaited<ReturnType<typeof createActiveAccount>>

async function addMember(base: NarrationBase, label: string): Promise<Member> {
  const account = await createActiveAccount(
    base.ctx,
    `jm-009-sec-${label}-${Date.now()}@example.test`,
    `JM-009 ${label}`,
  )
  const invitationId = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    account.email,
    'member',
  )
  await acceptInvitation(base.ctx, account.cookie, invitationId)
  return account
}

function asMember(base: NarrationBase, account: Member): NarrationBase {
  return { ...base, group: { ...base.group, account } }
}

async function grantMemberBudget(base: NarrationBase, userId: string): Promise<void> {
  const response = await base.ctx.client.request(
    `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/jm/usage/budgets`,
    {
      method: 'PUT',
      cookie: base.group.account.cookie,
      body: {
        entitlementId: openingIdFor(base.group.namespace),
        userId,
        model: 'synthetic-video-v1',
        unit: 'provider_fee_micros',
        limitAmount: 5000,
      },
    },
  )
  assert.equal(response.status, 200, `为成员配置预算失败: ${response.text}`)
}

async function budgetSnapshot(base: NarrationBase, taskId: string): Promise<string> {
  return JSON.stringify(budgetOf(await getBudget(base, taskId)))
}

async function assertBudgetStill(base: NarrationBase, taskId: string, snapshot: string): Promise<void> {
  assert.equal(await budgetSnapshot(base, taskId), snapshot, '拒绝后的预算账本不应变化')
}

const INTRUDER_BODIES = {
  forgedSettle: {
    executionId: 'exe-forged',
    usageId: 'usage_forged',
    measuredFeeMicros: 0,
  },
  release: { reason: 'intrude_release', kind: 'cancelled', confirmedNotCharged: true },
  review: { reason: 'intrude_review' },
}

async function assertIntruderDenied(
  intruder: NarrationBase,
  taskId: string,
  requestId: string,
): Promise<void> {
  const snapshot = await budgetSnapshot(intruder, taskId)
  assertJmError(
    await releaseBudget(intruder, taskId, requestId, INTRUDER_BODIES.release),
    intruder.group,
    403,
    'JM_AUTHORIZATION_DENIED',
  )
  assertJmError(
    await markBudgetReview(intruder, taskId, requestId, INTRUDER_BODIES.review),
    intruder.group,
    403,
    'JM_AUTHORIZATION_DENIED',
  )
  assertJmError(
    await settleBudget(intruder, taskId, requestId, INTRUDER_BODIES.forgedSettle),
    intruder.group,
    403,
    'JM_AUTHORIZATION_DENIED',
  )
  await assertBudgetStill(intruder, taskId, snapshot)
}

async function assertManualReservationIsolation(
  base: NarrationBase,
  baseA: NarrationBase,
  baseB: NarrationBase,
): Promise<void> {
  const task = await createBudgetTask(base, { budget: 1000 })
  await setTwoTenSecondSegments(base, task.id, task.version, task.segments)
  const reserved = budgetOf(
    await reserveBudget(baseA, task.id, { segmentIndex: 1, idempotencyKey: 'sec-manual-a' }),
  )
  assert.equal(reserved.reserved_total, 200)
  const snapshot = JSON.stringify(reserved)
  await assertIntruderDenied(base, task.id, 'sec-manual-a')
  await assertIntruderDenied(baseB, task.id, 'sec-manual-a')
  await assertBudgetStill(baseA, task.id, snapshot)
  const releaseBody = { reason: 'own_cancel', kind: 'cancelled' as const }
  const released = budgetOf(await releaseBudget(baseA, task.id, 'sec-manual-a', releaseBody))
  assert.equal(released.reserved_total, 0)
  assert.equal(released.reconciliation.balanced, true)
  const replay = await releaseBudget(baseA, task.id, 'sec-manual-a', releaseBody)
  assert.equal((replay.body as { replayed: boolean }).replayed, true)
  const afterRelease = await budgetSnapshot(base, task.id)
  assertJmError(
    await releaseBudget(base, task.id, 'sec-manual-a', releaseBody),
    base.group,
    403,
    'JM_AUTHORIZATION_DENIED',
  )
  await assertBudgetStill(base, task.id, afterRelease)
}

function reviewRequest(budget: ReturnType<typeof budgetOf>, segmentIndex: number) {
  const request = budget.requests
    .filter((entry) => entry.segment_index === segmentIndex && entry.status === 'review_required')
    .at(-1)
  assert.ok(request, '缺少待核对预算请求')
  return request
}

async function assertMemberGenerationIsolation(
  base: NarrationBase,
  baseA: NarrationBase,
  baseB: NarrationBase,
): Promise<void> {
  const task = await createBudgetTask(base, { budget: 1000 })
  await setTwoTenSecondSegments(base, task.id, task.version, task.segments)
  await applyBudgetLibrary(base, task.id)
  base.simulator.setNextUsageOverride({ feeUnknown: true })
  const attempt = await submitBudgetGeneration(baseA, task.id, 1, 'sec-gen-a')
  assert.equal(attempt.status, 'succeeded')
  assert.ok(attempt.providerRequestId)
  const reviewed = budgetOf(await getBudget(base, task.id))
  const request = reviewRequest(reviewed, 1)
  const snapshot = JSON.stringify(reviewed)
  await assertIntruderDenied(base, task.id, request.idempotency_key)
  await assertIntruderDenied(baseB, task.id, request.idempotency_key)
  await assertBudgetStill(base, task.id, snapshot)
  assertJmError(
    await markBudgetReview(baseA, task.id, request.idempotency_key, {
      reason: 'forged_receipt',
      providerRequestId: 'prov-forged',
    }),
    base.group,
    409,
    'JM_BUDGET_REQUEST_CONFLICT',
  )
  await assertBudgetStill(base, task.id, snapshot)
  const forged = INTRUDER_BODIES.forgedSettle
  const still = budgetOf(await settleBudget(baseA, task.id, request.idempotency_key, forged))
  assert.equal(still.actual_spent_total, 0)
  assert.equal(reviewRequest(still, 1).status, 'review_required')
  const usageId = realUsageIdOf(attempt)
  base.simulator.setUsageOverride(usageId, undefined)
  const settled = budgetOf(await settleBudget(baseA, task.id, request.idempotency_key, forged))
  const settledRequest = settled.requests.find((entry) => entry.idempotency_key === request.idempotency_key)!
  assert.equal(settledRequest.status, 'settled')
  assert.equal(settledRequest.measured_quantity, 80)
  assert.equal(settledRequest.execution_id, attempt.providerRequestId)
  assert.equal(settledRequest.usage_id, usageId)
  assert.notEqual(settledRequest.execution_id, forged.executionId)
  assert.equal(settled.actual_spent_total, 80)
  assert.equal(settled.reconciliation.balanced, true)
  await assertReversalRules(base, baseA, task.id, request.idempotency_key)
}

async function assertReversalRules(
  base: NarrationBase,
  baseA: NarrationBase,
  taskId: string,
  requestId: string,
): Promise<void> {
  const snapshot = await budgetSnapshot(base, taskId)
  assertJmError(
    await reverseBudget(baseA, taskId, requestId, {
      amount: 10,
      reason: 'member_reversal',
      idempotencyKey: 'sec-rev-member',
    }),
    base.group,
    403,
    'ROLE_FORBIDDEN',
  )
  await assertBudgetStill(base, taskId, snapshot)
  const revBody = { amount: 30, reason: 'owner_refund', idempotencyKey: 'sec-rev-1' }
  const firstRes = await reverseBudget(base, taskId, requestId, revBody)
  const first = budgetOf(firstRes)
  assert.equal((firstRes.body as { replayed: boolean }).replayed, false)
  assert.equal(first.actual_spent_total, 50)
  assert.equal(first.reversed_total, 30)
  assert.equal(first.reconciliation.balanced, true)
  assert.equal(first.ledger_entries.filter((entry) => entry.kind === 'reversal').length, 1)
  const afterFirst = await budgetSnapshot(base, taskId)
  const replayRes = await reverseBudget(base, taskId, requestId, revBody)
  budgetOf(replayRes)
  assert.equal((replayRes.body as { replayed: boolean }).replayed, true)
  await assertBudgetStill(base, taskId, afterFirst)
  assertJmError(
    await reverseBudget(base, taskId, requestId, { ...revBody, amount: 20 }),
    base.group,
    409,
    'JM_LEDGER_IDEMPOTENCY_CONFLICT',
  )
  await assertBudgetStill(base, taskId, afterFirst)
}

async function assertManualReviewAndSettleBlocked(base: NarrationBase): Promise<void> {
  const task = await createBudgetTask(base, { budget: 1000 })
  await setTwoTenSecondSegments(base, task.id, task.version, task.segments)
  budgetOf(await reserveBudget(base, task.id, { segmentIndex: 1, idempotencyKey: 'sec-review-1' }))
  const snapshot = await budgetSnapshot(base, task.id)
  assertJmError(
    await markBudgetReview(base, task.id, 'sec-review-1', {
      reason: 'forged_ref',
      providerRequestId: 'prov-forged',
    }),
    base.group,
    409,
    'JM_BUDGET_REQUEST_CONFLICT',
  )
  assertJmError(
    await markBudgetReview(base, task.id, 'sec-review-1', {
      reason: 'forged_ref',
      executionId: 'exe-forged',
    }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  await assertBudgetStill(base, task.id, snapshot)
  const reviewed = budgetOf(
    await markBudgetReview(base, task.id, 'sec-review-1', { reason: 'manual_review' }),
  )
  const request = reviewRequest(reviewed, 1)
  const reviewedSnapshot = JSON.stringify(reviewed)
  const replay = await markBudgetReview(base, task.id, 'sec-review-1', { reason: 'manual_review' })
  assert.equal((replay.body as { replayed: boolean }).replayed, true)
  assertJmError(
    await releaseBudget(base, task.id, request.idempotency_key, {
      reason: 'fake_not_charged',
      confirmedNotCharged: true,
    }),
    base.group,
    409,
    'JM_BUDGET_REVIEW_REQUIRED',
  )
  assertJmError(
    await settleBudget(base, task.id, request.idempotency_key, INTRUDER_BODIES.forgedSettle),
    base.group,
    409,
    'JM_BUDGET_STATE_INVALID',
  )
  await assertBudgetStill(base, task.id, reviewedSnapshot)
}

export async function budgetSecurityScenario(base: NarrationBase): Promise<void> {
  await seedJmPricingRules(base, { rate720: 20, rate480: 9 })
  const memberA = await addMember(base, 'a')
  const memberB = await addMember(base, 'b')
  await grantMemberBudget(base, memberA.userId)
  await grantMemberBudget(base, memberB.userId)
  const baseA = asMember(base, memberA)
  const baseB = asMember(base, memberB)
  await assertManualReservationIsolation(base, baseA, baseB)
  await assertMemberGenerationIsolation(base, baseA, baseB)
  await assertManualReviewAndSettleBlocked(base)
  await assertInProgressReleaseBlocked(base)
  await assertReleaseSubmitRace(base)
}
