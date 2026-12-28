import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  jpegBody,
  startTaskHarness,
  taskOf,
  type TaskHarness,
  type TaskScenario,
} from './support/tasks-http-harness.mts'
import {
  accountOf,
  bodyOf,
  reservationOf,
  usageClient,
  type UsageClient,
} from './support/usage-http-harness.mts'

const FEE = 'provider_fee_micros'
const DURATION = 'compute_ms'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

async function assertReservedState(u: UsageClient, sc: TaskScenario, taskId: string): Promise<void> {
  const reserved = await u.summary(sc, `?taskId=${taskId}`)
  assert.partialDeepStrictEqual(reservationOf(reserved, FEE), {
    estimatedAmountCny: cny('0.000300'),
    measuredQuantityCny: null,
  })
  assert.equal('estimatedAmountCny' in reservationOf(reserved, DURATION), false)
  assert.equal(reserved.reservations.length, 2)
  assert.equal(accountOf(reserved, FEE).reservedAmount, 300)
  assert.equal(accountOf(reserved, DURATION).reservedAmount, 1000)
  assert.equal(accountOf(reserved, FEE).settledAmount, 0)
  assert.equal(accountOf(reserved, DURATION).settledAmount, 0)
}

async function assertSettledState(
  h: TaskHarness,
  u: UsageClient,
  sc: TaskScenario,
  taskId: string,
  ids: { executionId: string; usageId: string | null },
): Promise<string> {
  const settled = await u.summary(sc, `?taskId=${taskId}`)
  assert.equal(accountOf(settled, FEE).reservedAmount, 0)
  assert.equal(accountOf(settled, DURATION).reservedAmount, 0)
  assert.equal(accountOf(settled, FEE).settledAmount, 360)
  assert.equal(accountOf(settled, DURATION).settledAmount, 1200)
  const feeReservation = reservationOf(settled, FEE)
  const durationReservation = reservationOf(settled, DURATION)
  assert.partialDeepStrictEqual(feeReservation, {
    settledAmountCny: cny('0.000360'),
    measuredQuantityCny: cny('0.000360'),
    reversedAmountCny: cny('0.000000'),
  })
  assert.partialDeepStrictEqual(
    settled.ledgerEntries.find((e) => e.unit === FEE && e.kind === 'settle'),
    {
      reservedDeltaCny: cny('-0.000300'),
      settledDeltaCny: cny('0.000360'),
      reversedDeltaCny: cny('0.000000'),
    },
  )
  assert.equal(feeReservation.status, 'settled')
  assert.equal(feeReservation.measuredQuantity, 360)
  assert.equal(feeReservation.settledAmount, 360)
  assert.equal(feeReservation.executionId, ids.executionId)
  assert.equal(feeReservation.usageId, ids.usageId)
  assert.equal(durationReservation.status, 'settled')
  assert.equal(durationReservation.measuredQuantity, 1200)
  assert.equal(durationReservation.settledAmount, 1200)
  assert.equal(settled.ledgerEntries.length, 4)
  assert.deepEqual(settled.ledgerEntries.map((entry) => entry.kind).sort(), [
    'reserve',
    'reserve',
    'settle',
    'settle',
  ])
  const events = await h.events(sc, taskId)
  assert.equal(events.filter((event) => event.type === 'task.budget_reserved').length, 1)
  assert.equal(events.filter((event) => event.type === 'task.budget_settled').length, 1)
  return settled.ledgerEntries.map((entry) => entry.id).join(',')
}

async function assertReconcileIdempotent(
  h: TaskHarness,
  u: UsageClient,
  sc: TaskScenario,
  taskId: string,
  ledgerIds: string,
): Promise<void> {
  taskOf(await h.postAction(sc, taskId, 'reconcile'), 200)
  const repeated = await u.summary(sc, `?taskId=${taskId}`)
  assert.equal(repeated.ledgerEntries.map((entry) => entry.id).join(','), ledgerIds)
  const repeatedEvents = await h.events(sc, taskId)
  assert.equal(repeatedEvents.filter((event) => event.type === 'task.budget_settled').length, 1)
}

async function assertUsageFilters(
  u: UsageClient,
  sc: TaskScenario,
  model: string,
  taskId: string,
): Promise<void> {
  const userId = sc.group.account.userId
  const byUser = await u.summary(sc, `?userId=${userId}&model=${model}`)
  assert.ok(byUser.accounts.every((entry) => entry.userId === userId))
  assert.ok(byUser.accounts.every((entry) => entry.model === model))
  const byUnit = await u.summary(sc, `?taskId=${taskId}&unit=${FEE}`)
  assert.equal(byUnit.accounts.length, 1)
  assert.equal(byUnit.reservations.length, 1)
  assert.ok(byUnit.ledgerEntries.every((entry) => entry.unit === FEE))
  const byProject = await u.summary(sc, `?projectId=${sc.project.id}`)
  assert.equal(byProject.accounts.length, 2)
  const bySpace = await u.summary(sc)
  assert.equal(bySpace.counts.reservations, 2)
}

test('成功执行按实测费用与时长分单位结算一次并可按维度追溯', async () => {
  const sc = await h.scenario('ic')
  const model = 'frame-model-v1'
  const u = usageClient(h)
  await u.configure(sc, {
    model,
    taskKind: 'node_frame',
    cny: { limit: '0.001000', estimate: '0.000300' },
    limits: { fee: 1000, duration: 2000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  const body = jpegBody('usage-settle-ic-1', { taskKind: 'node_frame' })
  const created = taskOf(await h.createTask(sc, body), 201)
  await assertReservedState(u, sc, created.id)
  const accepted = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.equal(accepted.status, 'accepted')
  assert.ok(accepted.executionId)
  assert.equal(h.simulator.executionOf(accepted.executionId)?.usageTotals.length, 2)
  h.simulator.complete(accepted.executionId)
  const done = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.equal(done.status, 'succeeded')
  const ledgerIds = await assertSettledState(h, u, sc, created.id, {
    executionId: accepted.executionId,
    usageId: done.usageId,
  })
  await assertReconcileIdempotent(h, u, sc, created.id, ledgerIds)
  await assertUsageFilters(u, sc, model, created.id)
})

test('并发提交只批准预算内任务且失败事务不残留预留或任务', async () => {
  const sc = await h.scenario('cy')
  const model = 'frame-model-budget'
  const userId = sc.group.account.userId
  const u = usageClient(h)
  await u.configure(sc, {
    model,
    taskKind: 'clip_frame',
    limits: { fee: 500, duration: 5000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  const [first, second] = await Promise.all([
    h.createTask(sc, jpegBody('usage-concurrent-cy-1', { taskKind: 'clip_frame' })),
    h.createTask(sc, jpegBody('usage-concurrent-cy-2', { taskKind: 'clip_frame' })),
  ])
  const statuses = [first.status, second.status].sort((left, right) => left - right)
  assert.deepEqual(statuses, [201, 409])
  const loser = first.status === 409 ? first : second
  assert.equal((loser.body as { code: string }).code, 'BUDGET_EXCEEDED')
  const winner = first.status === 201 ? first : second
  const winnerTask = taskOf(winner, 201)
  const settledAfterRace = await u.summary(sc)
  assert.equal(accountOf(settledAfterRace, FEE).reservedAmount, 300)
  assert.equal(accountOf(settledAfterRace, DURATION).reservedAmount, 1000)
  assert.equal(settledAfterRace.accounts.length, 2)
  assert.equal(settledAfterRace.reservations.length, 2)
  assert.equal(settledAfterRace.ledgerEntries.length, 2)
  assert.ok(settledAfterRace.reservations.every((entry) => entry.taskId === winnerTask.id))
  const taskList = bodyOf(await h.listTasks(sc), 200)
  assert.equal((taskList.tasks as unknown[]).length, 1)

  const lower = await h.usage(sc, 'PUT', '/budgets', {
    entitlementId: openingIdFor(sc.group.namespace),
    userId,
    model,
    unit: FEE,
    limitAmount: 100,
  })
  bodyOf(lower, 409)
  assert.equal((lower.body as { code: string }).code, 'BUDGET_LIMIT_BELOW_USED')
  const afterLower = await u.summary(sc)
  assert.equal(accountOf(afterLower, FEE).limitAmount, 500)
})

async function assertCancelReleases(h: TaskHarness, u: UsageClient, sc: TaskScenario): Promise<void> {
  const cancelTask = taskOf(
    await h.createTask(sc, jpegBody('usage-cancel-jm-1', { taskKind: 'node_frame' })),
    201,
  )
  const accepted = taskOf(await h.postAction(sc, cancelTask.id, 'reconcile'), 200)
  assert.equal(accepted.status, 'accepted')
  assert.ok(accepted.executionId)
  const cancelled = taskOf(await h.postAction(sc, cancelTask.id, 'cancel'), 200)
  assert.equal(cancelled.status, 'cancelled')
  const afterCancel = await u.summary(sc, `?taskId=${cancelTask.id}`)
  assert.equal(accountOf(afterCancel, FEE).reservedAmount, 0)
  assert.equal(accountOf(afterCancel, DURATION).reservedAmount, 0)
  assert.equal(accountOf(afterCancel, FEE).settledAmount, 0)
  assert.ok(afterCancel.reservations.every((entry) => entry.status === 'released'))
  assert.ok(afterCancel.reservations.every((entry) => entry.releaseReason !== null))
  assert.equal(afterCancel.ledgerEntries.filter((entry) => entry.kind === 'release').length, 2)
  assert.equal(afterCancel.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 0)

  h.simulator.setUsageTotals(accepted.executionId, [
    { unit: FEE, measured: 360, estimated: null, unknownCount: 0 },
    { unit: DURATION, measured: 1200, estimated: null, unknownCount: 0 },
  ])
  taskOf(await h.postAction(sc, cancelTask.id, 'reconcile'), 200)
  const late = await u.summary(sc, `?taskId=${cancelTask.id}`)
  assert.equal(accountOf(late, FEE).settledAmount, 0)
  assert.equal(accountOf(late, DURATION).settledAmount, 0)
  assert.ok(late.reservations.every((entry) => entry.status === 'released'))
  const cancelEvents = await h.events(sc, cancelTask.id)
  assert.equal(cancelEvents.filter((event) => event.type === 'task.budget_released').length, 1)
  assert.equal(cancelEvents.filter((event) => event.type === 'task.budget_settled').length, 0)
}

async function assertApprovalReleases(h: TaskHarness, u: UsageClient, sc: TaskScenario): Promise<void> {
  const approvalBody = jpegBody('usage-reject-jm-1', { taskKind: 'node_frame', requiresApproval: true })
  const approvalTask = taskOf(await h.createTask(sc, approvalBody), 201)
  assert.equal(approvalTask.status, 'awaiting_approval')
  const reservedApproval = await u.summary(sc, `?taskId=${approvalTask.id}`)
  assert.equal(accountOf(reservedApproval, FEE).reservedAmount, 300)
  const rejected = taskOf(await h.postAction(sc, approvalTask.id, 'approve', { decision: 'reject' }), 200)
  assert.equal(rejected.status, 'failed')
  const afterApproval = await u.summary(sc, `?taskId=${approvalTask.id}`)
  assert.equal(accountOf(afterApproval, FEE).reservedAmount, 0)
  assert.ok(afterApproval.reservations.every((entry) => entry.status === 'released'))
}

async function assertSubmitRejectReleases(h: TaskHarness, u: UsageClient, sc: TaskScenario): Promise<void> {
  const submitRejectTask = taskOf(
    await h.createTask(sc, jpegBody('usage-submit-reject-jm-1', { taskKind: 'node_frame' })),
    201,
  )
  h.simulator.failNextSubmit(400, 'INVALID_MEDIA', false)
  const submitRejected = taskOf(await h.postAction(sc, submitRejectTask.id, 'reconcile'), 200)
  assert.equal(submitRejected.status, 'failed')
  const afterSubmitReject = await u.summary(sc, `?taskId=${submitRejectTask.id}`)
  assert.equal(accountOf(afterSubmitReject, FEE).reservedAmount, 0)
  assert.ok(afterSubmitReject.reservations.every((entry) => entry.status === 'released'))
}

async function assertFailureReleases(
  h: TaskHarness,
  u: UsageClient,
  sc: TaskScenario,
  userId: string,
): Promise<void> {
  const failTask = taskOf(
    await h.createTask(sc, jpegBody('usage-fail-jm-1', { taskKind: 'node_frame' })),
    201,
  )
  const failAccepted = taskOf(await h.postAction(sc, failTask.id, 'reconcile'), 200)
  assert.equal(failAccepted.status, 'accepted')
  assert.ok(failAccepted.executionId)
  h.simulator.fail(failAccepted.executionId, 'MEDIA_FAILED')
  const failed = taskOf(await h.postAction(sc, failTask.id, 'reconcile'), 200)
  assert.equal(failed.status, 'failed')
  const afterFail = await u.summary(sc, `?userId=${userId}`)
  assert.equal(afterFail.totals.reservedAmount, 0)
  assert.equal(afterFail.totals.settledAmount, 0)
  assert.ok(afterFail.reservations.every((entry) => entry.status === 'released'))
  assert.equal(afterFail.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 0)
}

test('取消、审批拒绝、提交拒绝与执行失败释放预留且迟到结果不结算', async () => {
  const sc = await h.scenario('jm')
  const model = 'frame-model-release'
  const u = usageClient(h)
  await u.configure(sc, {
    model,
    taskKind: 'node_frame',
    limits: { fee: 5000, duration: 5000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  await assertCancelReleases(h, u, sc)
  await assertApprovalReleases(h, u, sc)
  await assertSubmitRejectReleases(h, u, sc)
  await assertFailureReleases(h, u, sc, sc.group.account.userId)
})

test('双账户并发预留、结算及取消后，实耗只计一次且余额与流水一致', async () => {
  const sc = await h.scenario('ic')
  const u = usageClient(h)
  await u.configure(sc, {
    model: 'frame-model-mixed',
    taskKind: 'node_frame',
    limits: { fee: 10000, duration: 30000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  const create = async (i: number) =>
    taskOf(await h.createTask(sc, jpegBody('mixed-budget-' + i, { taskKind: 'node_frame' })), 201)
  const first = await Promise.all(Array.from({ length: 8 }, (_, i) => create(i)))
  for (const [i, task] of first.entries()) {
    const accepted = taskOf(await h.postAction(sc, task.id, 'reconcile'), 200)
    assert.ok(accepted.executionId)
    if (i % 2 === 0) h.simulator.complete(accepted.executionId)
  }
  await Promise.all(
    first.flatMap(({ id }, i) => [
      create(i + first.length),
      h.postAction(sc, id, i % 2 === 0 ? 'reconcile' : 'cancel').then((response) => {
        assert.equal(taskOf(response, 200).status, i % 2 === 0 ? 'succeeded' : 'cancelled')
      }),
    ]),
  )
  const view = await u.summary(sc, '?model=frame-model-mixed')
  for (const [unit, estimate, actual] of [
    [FEE, 300, 360],
    [DURATION, 1000, 1200],
  ] as const) {
    const account = accountOf(view, unit)
    assert.equal(account.reservedAmount, 8 * estimate, unit)
    assert.equal(account.settledAmount, 4 * actual, unit)
    const entries = view.ledgerEntries.filter((entry) => entry.unit === unit)
    const reserves = entries.filter((entry) => entry.kind === 'reserve')
    assert.equal(entries.length, 24, unit)
    assert.equal(reserves.length, 16, unit)
    assert.equal(new Set(reserves.map((entry) => entry.taskId)).size, 16, unit)
    for (const [i, { id }] of first.entries()) {
      const kinds = entries
        .filter((entry) => entry.taskId === id)
        .map((entry) => entry.kind)
        .sort()
      const expected = i % 2 === 0 ? ['reserve', 'settle'] : ['release', 'reserve']
      assert.deepEqual(kinds, expected, unit + ' ' + id)
    }
  }
})

test('同一操作并发发布多个模型的价目，版本连续且不会争用同一版本', async () => {
  const sc = await h.scenario('ic')
  const versions = await Promise.all(
    ['alpha', 'beta', 'alpha', 'gamma'].map(async (model) => {
      const response = await h.usage(sc, 'POST', '/pricing-rules', {
        entitlementId: openingIdFor(sc.group.namespace),
        taskKind: 'node_frame',
        model,
        terms: [{ unit: FEE, estimateAmount: 300, multiplierNumerator: 1, multiplierDenominator: 1 }],
      })
      const rule = bodyOf(response, 201).rule as { version: number; model: string }
      assert.equal(rule.model, model)
      assert.ok(Number.isSafeInteger(rule.version))
      return rule.version
    }),
  )
  versions.sort((a, b) => a - b)
  assert.deepEqual(
    versions,
    Array.from({ length: 4 }, (_, i) => versions[0]! + i),
  )
})

function cny(amount: string) {
  return { currency: 'CNY', amount }
}

test('人民币预算与价目原文写入，冲突、越界及错单位拒绝且不改余额', async () => {
  const sc = await h.scenario('cy')
  const model = 'cny-model'
  const base = {
    entitlementId: openingIdFor(sc.group.namespace),
    userId: sc.group.account.userId,
    model,
    unit: FEE,
  }
  const put = (fields: Record<string, unknown>) => h.usage(sc, 'PUT', '/budgets', { ...base, ...fields })
  const saved = bodyOf(await put({ limitAmountCny: cny('100') }), 200).account
  assert.partialDeepStrictEqual(saved, {
    limitAmount: 100000000,
    limitAmountCny: cny('100.000000'),
    availableAmountCny: cny('100.000000'),
  })
  for (const fields of [
    { limitAmountCny: cny('0') },
    { limitAmountCny: cny('0.0000001') },
    { limitAmountCny: cny('1e2') },
    { limitAmountCny: cny('1000000000000') },
    { limitAmountCny: cny('9007199254.740992') },
    { limitAmountCny: { currency: 'USD', amount: '1' } },
    { limitAmountCny: cny('3.2568'), limitAmount: 3256801 },
    { limitAmountCny: cny('3'), unit: DURATION },
  ])
    bodyOf(await put(fields), 400)
  const summary = await usageClient(h).summary(sc, `?model=${model}`)
  assert.deepEqual(summary.accounts, [saved])
  const price = (fields: Record<string, unknown>) =>
    h.usage(sc, 'POST', '/pricing-rules', {
      entitlementId: openingIdFor(sc.group.namespace),
      model,
      taskKind: 'cny_frame',
      terms: [{ unit: FEE, multiplierNumerator: 1, multiplierDenominator: 1, ...fields }],
    })
  bodyOf(await price({ estimateAmountCny: cny('3.2568'), estimateAmount: 1 }), 400)
  const rule = bodyOf(await price({ estimateAmountCny: cny('3.2568') }), 201).rule
  assert.partialDeepStrictEqual(rule, {
    version: 1,
    terms: [{ estimateAmount: 3256800, estimateAmountCny: cny('3.256800') }],
  })
})
