import assert from 'node:assert/strict'
import { assertJmError, getTask, jmSend, jmTaskPath, taskOf } from './jm-http-flow.mts'
import type { NarrationBase } from './jm-http-narration-fixtures.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import {
  budgetOf,
  createBudgetTask,
  getBudget,
  markBudgetReview,
  putTaskBudget,
  releaseBudget,
  reserveBudget,
  reverseBudget,
  seedJmPricingRules,
  settleBudget,
} from './jm-009-http-fixtures.mts'

async function setTwoTenSecondSegments(
  base: NarrationBase,
  taskId: string,
  expectedVersion: number,
  segments: readonly Record<string, unknown>[],
  secondDuration = 10,
) {
  const segPath = `${jmTaskPath(base.group, base.project.id)}/${taskId}/segments`
  const res = await jmSend(base.ctx, base.group, 'PUT', segPath, {
    expectedVersion,
    segments: [
      { ...segments[0], duration: 10 },
      { ...segments[1], duration: secondDuration },
    ],
  })
  return taskOf(res, 200)
}

async function assertUnverifiedPaused(base: NarrationBase, taskId: string): Promise<void> {
  const unverified = budgetOf(await getBudget(base, taskId))
  assert.equal(unverified.pricing_status, 'unverified')
  assert.equal(unverified.paused, true)
  assert.equal(unverified.pause_reason, 'PRICING_RULE_MISSING')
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

async function assertReleaseAndReview(base: NarrationBase, taskId: string): Promise<void> {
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
  budgetOf(await reserveBudget(base, taskId, { segmentIndex: 1, idempotencyKey: 'rev-seg-1' }))
  const reviewed = budgetOf(
    await markBudgetReview(base, taskId, 'rev-seg-1', {
      reason: 'receipt_timeout',
      providerRequestId: 'prov-seedance-1001',
    }),
  )
  assert.equal(reviewed.rows[0]!.state, 'review_required')
  assert.equal(reviewed.reserved_total, 200)
  assertJmError(
    await reserveBudget(base, taskId, { segmentIndex: 1, idempotencyKey: 'rev-seg-1-new' }),
    base.group,
    409,
    'JM_SEGMENT_BUDGET_ACTIVE',
  )
  assertJmError(
    await releaseBudget(base, taskId, 'rev-seg-1', { reason: 'unsafe_release' }),
    base.group,
    409,
    'JM_BUDGET_REVIEW_REQUIRED',
  )
}

async function assertReversalChecks(base: NarrationBase, taskId: string): Promise<void> {
  const reversed = budgetOf(
    await reverseBudget(base, taskId, 'rev-seg-1', {
      amount: 35,
      reason: 'synthetic_refund',
      idempotencyKey: 'jm-rev-1',
    }),
  )
  assert.equal(reversed.actual_spent_total, 150)
  assert.equal(reversed.reconciliation.balanced, true)
  assertJmError(
    await reverseBudget(base, taskId, 'rev-seg-1', {
      amount: 200,
      reason: 'too_much',
      idempotencyKey: 'jm-rev-over',
    }),
    base.group,
    409,
    'JM_REVERSAL_EXCEEDS_SETTLED',
  )
}

async function assertSettleAndReversal(base: NarrationBase, taskId: string): Promise<void> {
  const missing = budgetOf(
    await settleBudget(base, taskId, 'rev-seg-1', {
      executionId: 'exe-1',
      usageId: 'use-1',
      measuredFeeMicros: null,
    }),
  )
  assert.equal(missing.rows[0]!.state, 'review_required')
  assert.equal(missing.reserved_total, 200)
  const settled = budgetOf(
    await settleBudget(base, taskId, 'rev-seg-1', {
      executionId: 'exe-1',
      usageId: 'use-1',
      measuredFeeMicros: 185,
    }),
  )
  assert.equal(settled.actual_spent_total, 185)
  assert.equal(settled.reconciliation.balanced, true)
  const replay = await settleBudget(base, taskId, 'rev-seg-1', {
    executionId: 'exe-1',
    usageId: 'use-1',
    measuredFeeMicros: 185,
  })
  assert.equal((replay.body as { replayed: boolean }).replayed, true)
  assertJmError(
    await settleBudget(base, taskId, 'rev-seg-1', {
      executionId: 'exe-1',
      usageId: 'use-1',
      measuredFeeMicros: 199,
    }),
    base.group,
    409,
    'JM_BUDGET_REQUEST_CONFLICT',
  )
  assertJmError(
    await releaseBudget(base, taskId, 'rev-seg-1', { reason: 'after_settle', confirmedNotCharged: true }),
    base.group,
    409,
    'JM_BUDGET_STATE_INVALID',
  )
  await assertReversalChecks(base, taskId)
}

export async function lifecycleReconcileAndReviewScenario(base: NarrationBase): Promise<void> {
  await seedJmPricingRules(base, { rate720: 20, rate480: 9 })
  const task = await createBudgetTask(base, { budget: 1000 })
  await setTwoTenSecondSegments(base, task.id, 1, task.segments)
  await assertReleaseAndReview(base, task.id)
  await assertSettleAndReversal(base, task.id)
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
    settledAmount: 185,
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
