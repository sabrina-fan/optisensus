import assert from 'node:assert/strict'
import { assertJmError, getTask, jmSend, jmTaskPath, taskOf } from './jm-http-flow.mts'
import type { NarrationBase } from './jm-http-narration-fixtures.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import {
  applyBudgetLibrary,
  budgetOf,
  createBudgetTask,
  getBudget,
  markBudgetReview,
  putTaskBudget,
  realUsageIdOf,
  refreshBudgetGeneration,
  releaseBudget,
  reserveBudget,
  reverseBudget,
  seedJmPricingRules,
  setTwoTenSecondSegments,
  settleBudget,
  submitBudgetGeneration,
} from './jm-009-http-fixtures.mts'

async function assertUnverifiedPaused(base: NarrationBase, taskId: string): Promise<void> {
  const unverified = budgetOf(await getBudget(base, taskId))
  assert.equal(unverified.pricing_status, 'unverified')
  assert.equal(unverified.paused, true)
  assert.equal(unverified.pause_reason, 'PRICING_RULE_MISSING')
  assert.equal(unverified.rows[0]?.can_reserve, false)
  assert.equal(unverified.rows[0]?.pause_reason, 'PRICING_RULE_MISSING')
  assertJmError(
    await reserveBudget(base, taskId, { segmentIndex: 1, idempotencyKey: 'req-no-price' }),
    base.group,
    409,
    'JM_PRICING_RULE_MISSING',
  )
}

async function assertRaisedBudgetAndRequote(
  base: NarrationBase,
  task: { id: string; version: number; segments: Record<string, unknown>[] },
): Promise<void> {
  const quoted = budgetOf(await getBudget(base, task.id))
  assert.equal(quoted.pricing_status, 'configured')
  assert.equal(quoted.rows[0]!.profile.resolution, '720p')
  assert.equal(quoted.rows[1]!.profile.resolution, '480p')
  const total = quoted.rows[0]!.duration * 20 + quoted.rows[1]!.duration * 9
  assert.equal(quoted.task_budget_shortfall, total - 1)
  assertJmError(
    await putTaskBudget(base, task.id, { expectedVersion: task.version, budget: 0 }),
    base.group,
    422,
    'JM_BUDGET_INVALID',
  )
  const raisedRes = await putTaskBudget(base, task.id, { expectedVersion: task.version, budget: 1200 })
  const raised = budgetOf(raisedRes)
  assert.equal(raised.shortfall, 0)
  assert.equal(raised.actual_spent_total, 0)
  assert.equal(raised.paused, false)
  const version = (raisedRes.body as { task: { version: number } }).task.version
  const oldSig = quoted.rows[0]!.quote_signature
  await setTwoTenSecondSegments(base, task.id, version, task.segments, 12)
  const requoted = budgetOf(await getBudget(base, task.id))
  assert.equal(requoted.rows[0]!.estimated_amount, 200)
  assert.equal(requoted.rows[1]!.estimated_amount, 108)
  assert.notEqual(requoted.rows[0]!.quote_signature, oldSig)
  assertJmError(
    await reserveBudget(base, task.id, {
      segmentIndex: 1,
      idempotencyKey: 'req-stale-quote',
      expectedQuoteSignature: oldSig,
    }),
    base.group,
    409,
    'JM_BUDGET_REQUEST_CONFLICT',
  )
}

export async function estimateRequoteAndPauseScenario(base: NarrationBase): Promise<void> {
  const task = await createBudgetTask(base, { budget: 1 })
  await assertUnverifiedPaused(base, task.id)
  await seedJmPricingRules(base, { rate720: 20, rate480: 9 })
  await assertRaisedBudgetAndRequote(base, task)
}

async function assertConcurrentDuplicates(base: NarrationBase, taskId: string, sig: string): Promise<void> {
  const results = await Promise.all(
    Array.from({ length: 5 }, () =>
      reserveBudget(base, taskId, {
        segmentIndex: 1,
        idempotencyKey: 'req-dup-1',
        expectedQuoteSignature: sig,
      }),
    ),
  )
  for (const res of results) assert.equal(res.status, 200, res.text)
  assert.equal(results.filter((r) => (r.body as { replayed: boolean }).replayed === false).length, 1)
  const afterDup = budgetOf(await getBudget(base, taskId))
  assert.equal(afterDup.reserved_total, 200)
  assert.equal(afterDup.actual_spent_total, 0)
  assert.equal(afterDup.ledger_entries.filter((e) => e.kind === 'reserve').length, 1)
  assert.equal(afterDup.reconciliation.balanced, true)
  assertJmError(
    await reserveBudget(base, taskId, { segmentIndex: 2, idempotencyKey: 'req-dup-1' }),
    base.group,
    409,
    'JM_BUDGET_REQUEST_CONFLICT',
  )
  assertJmError(
    await reserveBudget(base, taskId, { segmentIndex: 1, idempotencyKey: 'req-other-key' }),
    base.group,
    409,
    'JM_SEGMENT_BUDGET_ACTIVE',
  )
}

export async function idempotencyAndConcurrencyScenario(base: NarrationBase): Promise<void> {
  await seedJmPricingRules(base, { rate720: 20, rate480: 9 })
  const task = await createBudgetTask(base, { budget: 2000 })
  await setTwoTenSecondSegments(base, task.id, task.version, task.segments)
  const sig = budgetOf(await getBudget(base, task.id)).rows[0]!.quote_signature
  await assertConcurrentDuplicates(base, task.id, sig)
  const taskA = await createBudgetTask(base, { budget: 1000 })
  const taskB = await createBudgetTask(base, { budget: 1000 })
  await Promise.all([
    setTwoTenSecondSegments(base, taskA.id, 1, taskA.segments),
    setTwoTenSecondSegments(base, taskB.id, 1, taskB.segments),
  ])
  const race = await Promise.all([
    reserveBudget(base, taskA.id, { segmentIndex: 1, idempotencyKey: 'race-a-1' }),
    reserveBudget(base, taskB.id, { segmentIndex: 1, idempotencyKey: 'race-b-1' }),
  ])
  assert.deepEqual(
    race.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  )
  assert.equal(budgetOf(race.find((r) => r.status === 200)!).account?.reserved_amount, 400)
  assertJmError(
    race.find((r) => r.status === 409)!,
    base.group,
    409,
    'JM_BUDGET_EXCEEDED',
  )
}

async function assertReleaseBeforeSubmit(base: NarrationBase, taskId: string): Promise<void> {
  budgetOf(await reserveBudget(base, taskId, { segmentIndex: 1, idempotencyKey: 'rel-1' }))
  const afterRel = budgetOf(
    await releaseBudget(base, taskId, 'rel-1', { reason: 'cancelled_before_submit', kind: 'cancelled' }),
  )
  assert.equal(afterRel.reserved_total, 0)
  assert.equal(afterRel.reconciliation.balanced, true)
  const relReplay = await releaseBudget(base, taskId, 'rel-1', {
    reason: 'cancelled_before_submit',
    kind: 'cancelled',
  })
  assert.equal((relReplay.body as { replayed: boolean }).replayed, true)
  assert.equal(taskOf(await getTask(base.ctx, base.group, base.project.id, taskId), 200).spent, 0)
}

function latestRequest(budget: ReturnType<typeof budgetOf>, segmentIndex: number, status?: string) {
  const matches = budget.requests.filter(
    (request) =>
      request.segment_index === segmentIndex && (status === undefined || request.status === status),
  )
  assert.ok(matches.length > 0, `缺少第${segmentIndex}段预算请求`)
  return matches.at(-1)!
}

async function assertRealSettle(base: NarrationBase, taskId: string): Promise<string> {
  const firstAttempt = await submitBudgetGeneration(base, taskId, 1, 'jmg-budget-life-1')
  assert.equal(firstAttempt.status, 'succeeded')
  assert.ok(firstAttempt.providerRequestId)
  const settledBudget = budgetOf(await getBudget(base, taskId))
  const firstRequest = latestRequest(settledBudget, 1, 'settled')
  assert.equal(firstRequest.settled_amount, 80)
  assert.equal(firstRequest.measured_quantity, 80)
  assert.equal(firstRequest.execution_id, firstAttempt.providerRequestId)
  assert.equal(firstRequest.usage_id, realUsageIdOf(firstAttempt))
  assert.equal(settledBudget.actual_spent_total, 80)
  assert.equal(settledBudget.reserved_total, 0)
  assert.equal(settledBudget.reconciliation.balanced, true)
  assert.equal(settledBudget.ledger_entries.filter((entry) => entry.kind === 'reserve').length, 2)
  assert.equal(settledBudget.ledger_entries.filter((entry) => entry.kind === 'settle').length, 1)
  assert.equal(taskOf(await getTask(base.ctx, base.group, base.project.id, taskId), 200).spent, 80)
  assertJmError(
    await releaseBudget(base, taskId, firstRequest.idempotency_key, { reason: 'after_settle' }),
    base.group,
    409,
    'JM_BUDGET_STATE_INVALID',
  )
  assertJmError(
    await markBudgetReview(base, taskId, firstRequest.idempotency_key, { reason: 'after_settle' }),
    base.group,
    409,
    'JM_BUDGET_STATE_INVALID',
  )
  return firstRequest.idempotency_key
}

async function assertUnknownReceiptReview(base: NarrationBase): Promise<void> {
  const task = await createBudgetTask(base, { budget: 1000 })
  await setTwoTenSecondSegments(base, task.id, task.version, task.segments)
  await applyBudgetLibrary(base, task.id)
  base.simulator.setNextUsageOverride({ feeUnknown: true })
  const secondAttempt = await submitBudgetGeneration(base, task.id, 1, 'jmg-budget-review-1')
  assert.equal(secondAttempt.status, 'succeeded')
  assert.ok(secondAttempt.providerRequestId)
  const reviewed = budgetOf(await getBudget(base, task.id))
  const secondRequest = latestRequest(reviewed, 1, 'review_required')
  assert.equal(secondRequest.reserved_amount, 200)
  assert.equal(secondRequest.settled_at, null)
  assert.equal(secondRequest.released_at, null)
  assert.equal(reviewed.reserved_total, 200)
  assert.equal(reviewed.rows[0]?.can_reserve, false)
  assert.equal(reviewed.rows[0]?.pause_reason, 'REVIEW_REQUIRED')
  assert.equal(reviewed.reconciliation.balanced, true)
  assertJmError(
    await reserveBudget(base, task.id, { segmentIndex: 1, idempotencyKey: 'review-blocked-1' }),
    base.group,
    409,
    'JM_SEGMENT_BUDGET_ACTIVE',
  )
  assertJmError(
    await releaseBudget(base, task.id, secondRequest.idempotency_key, { reason: 'unsafe_release' }),
    base.group,
    409,
    'JM_BUDGET_REVIEW_REQUIRED',
  )
  const forged = { executionId: 'exe-forged', usageId: 'usage_forged', measuredFeeMicros: 0 }
  const forgedSettle = budgetOf(await settleBudget(base, task.id, secondRequest.idempotency_key, forged))
  assert.equal(latestRequest(forgedSettle, 1).status, 'review_required')
  assert.equal(forgedSettle.reserved_total, 200)
  assert.equal(forgedSettle.actual_spent_total, 0)
  const tamper = await markBudgetReview(base, task.id, secondRequest.idempotency_key, {
    reason: 'forged_receipt',
    providerRequestId: 'prov-forged',
  })
  assertJmError(tamper, base.group, 409, 'JM_BUDGET_REQUEST_CONFLICT')
  const unchanged = budgetOf(await getBudget(base, task.id))
  assert.deepEqual(latestRequest(unchanged, 1), secondRequest)
  const ledgerUnchanged = unchanged.ledger_entries.filter((entry) => entry.kind === 'settle').length
  assert.equal(ledgerUnchanged, 0)
  await assertRealReceiptSettles(base, task.id, secondAttempt, secondRequest)
}

async function assertRealReceiptSettles(
  base: NarrationBase,
  taskId: string,
  attempt: Awaited<ReturnType<typeof submitBudgetGeneration>>,
  request: ReturnType<typeof latestRequest>,
): Promise<void> {
  const forged = { executionId: 'exe-forged', usageId: 'usage_forged', measuredFeeMicros: 0 }
  const usageId = realUsageIdOf(attempt)
  base.simulator.setUsageOverride(usageId, undefined)
  const settled = budgetOf(await settleBudget(base, taskId, request.idempotency_key, forged))
  const settledRequest = latestRequest(settled, 1, 'settled')
  assert.equal(settledRequest.measured_quantity, 80)
  assert.equal(settledRequest.execution_id, attempt.providerRequestId)
  assert.equal(settledRequest.usage_id, usageId)
  assert.notEqual(settledRequest.execution_id, forged.executionId)
  assert.notEqual(settledRequest.usage_id, forged.usageId)
  assert.equal(settled.actual_spent_total, 80)
  assert.equal(settled.reconciliation.balanced, true)
  const realBody = {
    executionId: attempt.providerRequestId!,
    usageId,
    measuredFeeMicros: 80,
  }
  const replay = await settleBudget(base, taskId, request.idempotency_key, realBody)
  assert.equal((replay.body as { replayed: boolean }).replayed, true)
  assertJmError(
    await settleBudget(base, taskId, request.idempotency_key, forged),
    base.group,
    409,
    'JM_BUDGET_REQUEST_CONFLICT',
  )
  const refreshed = await refreshBudgetGeneration(base, taskId, attempt.attemptId)
  assert.equal(refreshed.status, 'succeeded')
  const afterRefresh = budgetOf(await getBudget(base, taskId))
  assert.equal(afterRefresh.ledger_entries.filter((entry) => entry.kind === 'settle').length, 1)
  assert.equal(afterRefresh.actual_spent_total, 80)
  assert.equal(afterRefresh.reconciliation.balanced, true)
  assertJmError(
    await releaseBudget(base, taskId, request.idempotency_key, {
      reason: 'after_settle',
      confirmedNotCharged: true,
    }),
    base.group,
    409,
    'JM_BUDGET_STATE_INVALID',
  )
}

async function assertReversalChecks(base: NarrationBase, taskId: string, firstKey: string): Promise<void> {
  const reversed = budgetOf(
    await reverseBudget(base, taskId, firstKey, {
      amount: 35,
      reason: 'synthetic_refund',
      idempotencyKey: 'jm-rev-1',
    }),
  )
  assert.equal(reversed.actual_spent_total, 45)
  assert.equal(reversed.reconciliation.balanced, true)
  assertJmError(
    await reverseBudget(base, taskId, firstKey, {
      amount: 200,
      reason: 'too_much',
      idempotencyKey: 'jm-rev-over',
    }),
    base.group,
    409,
    'JM_REVERSAL_EXCEEDS_SETTLED',
  )
}

export async function lifecycleReconcileAndReviewScenario(base: NarrationBase): Promise<void> {
  await seedJmPricingRules(base, { rate720: 20, rate480: 9 })
  const task = await createBudgetTask(base, { budget: 1000 })
  await setTwoTenSecondSegments(base, task.id, 1, task.segments)
  await applyBudgetLibrary(base, task.id)
  await assertReleaseBeforeSubmit(base, task.id)
  const firstKey = await assertRealSettle(base, task.id)
  await assertUnknownReceiptReview(base)
  await assertReversalChecks(base, task.id, firstKey)
  const summaryRes = await base.ctx.client.request(
    `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/jm/usage/summary`,
    { method: 'GET', cookie: base.group.account.cookie },
  )
  assert.equal(summaryRes.status, 200, summaryRes.text)
  const totals = (
    summaryRes.body as { totals: { reservedAmount: number; settledAmount: number; reversedAmount: number } }
  ).totals
  assert.deepEqual(totals, {
    ...totals,
    reservedAmount: 0,
    settledAmount: 160,
    reversedAmount: 35,
  })
}

async function assertViewerReadOnly(base: NarrationBase, basePath: string): Promise<void> {
  const viewer = await createActiveAccount(base.ctx, 'jm-009-viewer@example.test', 'viewer')
  const invitationId = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(base.ctx, viewer.cookie, invitationId)
  assert.equal(
    (await base.ctx.client.request(basePath, { method: 'GET', cookie: viewer.cookie })).status,
    200,
  )
  for (const [method, suffix, body] of [
    ['PUT', '', { expectedVersion: 1, budget: 500 }],
    ['POST', '/reserve', { segmentIndex: 1, idempotencyKey: 'v-res' }],
    ['POST', '/requests/any/release', { reason: 'v' }],
    ['POST', '/requests/any/mark-review', { reason: 'v' }],
    ['POST', '/requests/any/settle', { executionId: 'e', usageId: 'u', measuredFeeMicros: 1 }],
    ['POST', '/requests/any/reverse', { amount: 1, reason: 'v', idempotencyKey: 'k' }],
  ] as const) {
    const res = await base.ctx.client.request(`${basePath}${suffix}`, { method, cookie: viewer.cookie, body })
    assert.equal(res.status, 403, `只读成员写入应被拒绝: ${suffix} ${res.text}`)
  }
}

export async function budgetPermissionAndIsolationScenario(base: NarrationBase): Promise<void> {
  await seedJmPricingRules(base, { rate720: 20, rate480: 9 })
  const task = await createBudgetTask(base, { budget: 1000 })
  const basePath = `${jmTaskPath(base.group, base.project.id)}/${task.id}/budget`
  assert.equal((await base.ctx.client.request(basePath, { method: 'GET' })).status, 401)
  assertJmError(
    await putTaskBudget(base, task.id, { expectedVersion: 1, budget: 1000, ownerNamespace: 'ns_forged' }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await reserveBudget(base, task.id, { segmentIndex: 1, idempotencyKey: 'forged', userId: 'u_forged' }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  const otherProject = await createNamedProject(base.ctx, base.group, 'JM-009 另一项目')
  assertJmError(
    await jmSend(base.ctx, base.group, 'GET', `${jmTaskPath(base.group, otherProject.id)}/${task.id}/budget`),
    base.group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  const icGroup = await createSyntheticGroup(base.ctx, 'jm-009-ic', 'ic')
  assertJmError(
    await base.ctx.client.request(basePath, { method: 'GET', cookie: icGroup.account.cookie }),
    base.group,
    403,
    'WORKBENCH_FORBIDDEN',
  )
  await assertViewerReadOnly(base, basePath)
}
