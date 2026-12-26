import assert from 'node:assert/strict'
import { assertJmError, getTask, taskOf } from './jm-http-flow.mts'
import { setBudget, type NarrationBase } from './jm-http-narration-fixtures.mts'
import {
  applyBudgetLibrary,
  budgetOf,
  createBudgetTask,
  getBudget,
  markBudgetReview,
  realUsageIdOf,
  releaseBudget,
  reserveBudget,
  seedJmPricingRules,
  setTwoTenSecondSegments,
  settleBudget,
  submitBudgetGeneration,
} from './jm-009-http-fixtures.mts'

type SettleBody = { executionId: string; usageId: string; measuredFeeMicros: number }

async function settleConcurrently(base: NarrationBase, taskId: string, requestId: string, body: SettleBody) {
  const responses = await Promise.all(
    Array.from({ length: 5 }, () => settleBudget(base, taskId, requestId, body)),
  )
  for (const response of responses) assert.equal(response.status, 200, response.text)
  assert.equal(
    responses.filter((response) => (response.body as { replayed: boolean }).replayed === false).length,
    1,
  )
  assert.equal(
    responses.filter((response) => (response.body as { replayed: boolean }).replayed === true).length,
    4,
  )
  const settledBudget = budgetOf(await getBudget(base, taskId))
  assert.equal(settledBudget.actual_spent_total, 80)
  assert.equal(typeof settledBudget.requests[0]?.settled_at, 'string')
  assert.equal(settledBudget.requests[0]?.released_at, null)
  assert.equal(settledBudget.reconciliation.balanced, true)
  assert.equal(settledBudget.ledger_entries.filter((entry) => entry.kind === 'settle').length, 1)
  assert.equal(settledBudget.ledger_entries.filter((entry) => entry.kind === 'reserve').length, 1)
  assert.equal(taskOf(await getTask(base.ctx, base.group, base.project.id, taskId), 200).spent, 80)
  return JSON.stringify(settledBudget.ledger_entries)
}

async function assertSettledImmutable(
  base: NarrationBase,
  taskId: string,
  requestId: string,
  body: SettleBody,
  ledgerSnapshot: string,
) {
  const replayed = await settleBudget(base, taskId, requestId, body)
  assert.equal((replayed.body as { replayed: boolean }).replayed, true)
  const afterReplay = budgetOf(await getBudget(base, taskId))
  assert.equal(JSON.stringify(afterReplay.ledger_entries), ledgerSnapshot)
  assertJmError(
    await settleBudget(base, taskId, requestId, { ...body, measuredFeeMicros: 81 }),
    base.group,
    409,
    'JM_BUDGET_REQUEST_CONFLICT',
  )
  assertJmError(
    await releaseBudget(base, taskId, requestId, {
      reason: 'late_cancel',
      confirmedNotCharged: true,
    }),
    base.group,
    409,
    'JM_BUDGET_STATE_INVALID',
  )
  assertJmError(
    await markBudgetReview(base, taskId, requestId, { reason: 'late_review' }),
    base.group,
    409,
    'JM_BUDGET_STATE_INVALID',
  )
}

async function assertReleasedTerminal(base: NarrationBase, taskId: string) {
  budgetOf(await reserveBudget(base, taskId, { segmentIndex: 2, idempotencyKey: 'conc-release-2' }))
  const released = budgetOf(
    await releaseBudget(base, taskId, 'conc-release-2', {
      reason: 'cancelled_before_submit',
      kind: 'cancelled',
    }),
  )
  assert.equal(released.rows[1]!.state, 'cancelled')
  const cancelled = released.requests.find((entry) => entry.idempotency_key === 'conc-release-2')
  assert.equal(cancelled?.settled_at, null)
  assert.equal(typeof cancelled?.released_at, 'string')
  const releaseReplay = await releaseBudget(base, taskId, 'conc-release-2', {
    reason: 'cancelled_before_submit',
    kind: 'cancelled',
  })
  assert.equal((releaseReplay.body as { replayed: boolean }).replayed, true)
  assertJmError(
    await settleBudget(base, taskId, 'conc-release-2', {
      executionId: 'exe-conc-2',
      usageId: 'use-conc-2',
      measuredFeeMicros: 50,
    }),
    base.group,
    409,
    'JM_BUDGET_STATE_INVALID',
  )
  assertJmError(
    await markBudgetReview(base, taskId, 'conc-release-2', { reason: 'after_release' }),
    base.group,
    409,
    'JM_BUDGET_STATE_INVALID',
  )
  const finalBudget = budgetOf(await getBudget(base, taskId))
  assert.equal(finalBudget.actual_spent_total, 80)
  assert.equal(finalBudget.reconciliation.balanced, true)
  assert.equal(taskOf(await getTask(base.ctx, base.group, base.project.id, taskId), 200).spent, 80)
}

export async function concurrentSettleAndTerminalScenario(base: NarrationBase): Promise<void> {
  await seedJmPricingRules(base, { rate720: 20, rate480: 9 })
  const task = await createBudgetTask(base, { budget: 1000 })
  await setTwoTenSecondSegments(base, task.id, task.version, task.segments)
  await applyBudgetLibrary(base, task.id)
  base.simulator.setNextUsageOverride({ feeUnknown: true })
  const attempt = await submitBudgetGeneration(base, task.id, 1, 'jmg-budget-conc-1')
  assert.equal(attempt.status, 'succeeded')
  assert.ok(attempt.providerRequestId)
  const reviewed = budgetOf(await getBudget(base, task.id))
  const request = reviewed.requests.find((entry) => entry.segment_index === 1)!
  assert.equal(request.status, 'review_required')
  assert.equal(reviewed.reserved_total, 200)
  assert.equal(reviewed.actual_spent_total, 0)
  const usageId = realUsageIdOf(attempt)
  base.simulator.setUsageOverride(usageId, undefined)
  const settleBody = { executionId: attempt.providerRequestId, usageId, measuredFeeMicros: 80 }
  const submitsBefore = base.simulator.operations.filter((operation) => operation.kind === 'submit').length
  const ledgerSnapshot = await settleConcurrently(base, task.id, request.idempotency_key, settleBody)
  assert.equal(
    base.simulator.operations.filter((operation) => operation.kind === 'submit').length,
    submitsBefore,
    '结算不应重新调用生成',
  )
  await assertSettledImmutable(base, task.id, request.idempotency_key, settleBody, ledgerSnapshot)
  await assertReleasedTerminal(base, task.id)
}

export async function overLimitScenario(base: NarrationBase): Promise<void> {
  await seedJmPricingRules(base, { rate720: 2, rate480: 1 })
  const task = await createBudgetTask(base, { budget: 1000 })
  await setTwoTenSecondSegments(base, task.id, task.version, task.segments)
  await applyBudgetLibrary(base, task.id)
  const attempt = await submitBudgetGeneration(base, task.id, 1, 'jmg-overlimit-1')
  assert.equal(attempt.status, 'succeeded')
  const receipt = realUsageIdOf(attempt)
  const after = budgetOf(await getBudget(base, task.id))
  assert.equal(after.requests[0]?.usage_id, receipt)
  assert.equal(after.requests[0]?.status, 'review_required')
  assert.equal(after.requests[0]?.review_reason, 'budget_exceeded_on_settlement')
  assert.equal(after.reserved_total, 20)
  assert.equal(after.account?.reserved_amount, 20)
  assert.equal(after.account?.settled_amount, 0)
  assert.equal(after.actual_spent_total, 0)
  assert.equal(after.ledger_entries.filter((row) => row.kind === 'settle').length, 0)
  assert.equal(after.reconciliation.balanced, true)
  const request = after.requests[0]
  assert.ok(request && attempt.providerRequestId)
  const submits = () => base.simulator.operations.filter((op) => op.kind === 'submit').length
  const before = submits()
  await setBudget(base.ctx, base.group, 'synthetic-video-v1', 'provider_fee_micros', 100)
  await settleConcurrently(base, task.id, request.idempotency_key, {
    executionId: attempt.providerRequestId,
    usageId: receipt,
    measuredFeeMicros: 80,
  })
  const recovered = budgetOf(await getBudget(base, task.id))
  assert.equal(recovered.account?.settled_amount, 80)
  assert.equal(recovered.account?.reserved_amount, 0)
  assert.equal(submits(), before)
}
