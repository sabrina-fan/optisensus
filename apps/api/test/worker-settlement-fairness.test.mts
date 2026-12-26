import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  jpegBody,
  startTaskHarness,
  taskOf,
  type TaskHarness,
  type TaskScenario,
} from './support/tasks-http-harness.mts'
import { usageClient } from './support/usage-http-harness.mts'
import {
  readTaskLeaseProbe,
  rejectNewSettlementEvents,
  setTaskLeaseProbe,
  setTaskStatusProbe,
} from '../../../infrastructure/database/support/worker-outbox-recovery-probe.mts'
import { countEvents, sleep, waitTask } from './support/worker-task-helpers.mts'
import { waitFor } from './support/worker-process.mts'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

type UsageClient = ReturnType<typeof usageClient>
type RankedTarget = {
  readonly target: ReturnType<typeof taskOf>
  readonly failedIds: readonly string[]
}
type WorkerHandle = Awaited<ReturnType<typeof h.startWorker>>

async function configureFairness(u: UsageClient, sc: TaskScenario) {
  await u.configure(sc, {
    model: 'worker-fairness-model',
    taskKind: 'node_frame',
    limits: { fee: 1_000_000, duration: 1_000_000 },
    terms: { feeEstimate: 100, durationEstimate: 100 },
  })
}

async function seedRankedTargets(sc: TaskScenario): Promise<RankedTarget> {
  const ranked: Array<{ id: string; created: ReturnType<typeof taskOf> }> = []
  for (let index = 0; index < 40; index += 1) {
    const created = taskOf(
      await h.createTask(sc, jpegBody(`worker-fairness-ranked-${index}`, { taskKind: 'node_frame' })),
      201,
    )
    ranked.push({ id: created.id, created })
  }
  ranked.sort((left, right) => left.id.localeCompare(right.id))
  const target = ranked.at(-1)!.created
  const failedIds = ranked.slice(0, -1).map((entry) => entry.id)
  for (const id of failedIds) await setTaskStatusProbe(h.adminUrl, id, 'failed')
  return { target, failedIds }
}

async function startSlowWorker(): Promise<WorkerHandle> {
  return await h.startWorker({
    env: {
      OPTISENSUS_WORKER_ID: 'worker-fairness-slow',
      OPTISENSUS_WORKER_POLL_INTERVAL_MS: '20',
      OPTISENSUS_WORKER_LEASE_MS: '30000',
      OPTISENSUS_WORKER_SHUTDOWN_GRACE_MS: '50',
    },
  })
}

async function driveSlowTarget(sc: TaskScenario, targetId: string): Promise<void> {
  const accepted = await waitTask(h, sc, targetId, (task) => task.status === 'accepted', '目标任务受理')
  assert.ok(accepted.executionId)
  h.simulator.complete(accepted.executionId)
  await waitTask(h, sc, targetId, (task) => task.status === 'succeeded', '目标任务成功')
  const succeededLease = await readTaskLeaseProbe(h.adminUrl, targetId)
  assert.equal(succeededLease.status, 'succeeded')
  await setTaskLeaseProbe(h.adminUrl, targetId, { owner: null, token: null, expiresAt: null })
}

async function seedBlockedReservations(
  sc: TaskScenario,
): Promise<{ readonly approvalId: string; readonly leasedId: string }> {
  const approval = taskOf(
    await h.createTask(
      sc,
      jpegBody('worker-fairness-approval-1', { taskKind: 'node_frame', requiresApproval: true }),
    ),
    201,
  )
  assert.equal(approval.status, 'awaiting_approval')
  const leased = taskOf(
    await h.createTask(sc, jpegBody('worker-fairness-leased-1', { taskKind: 'node_frame' })),
    201,
  )
  await setTaskStatusProbe(h.adminUrl, leased.id, 'succeeded')
  await setTaskLeaseProbe(h.adminUrl, leased.id, {
    owner: 'worker-leased-other',
    token: `token-${leased.id}`,
    expiresAt: new Date(Date.now() + 60_000),
  })
  return { approvalId: approval.id, leasedId: leased.id }
}

async function assertTargetSettled(sc: TaskScenario, u: UsageClient, targetId: string): Promise<void> {
  const settled = await u.summary(sc, `?taskId=${targetId}`)
  assert.ok(settled.reservations.every((entry) => entry.status === 'settled'))
  assert.deepEqual(settled.ledgerEntries.map((entry) => entry.kind).sort(), [
    'reserve',
    'reserve',
    'settle',
    'settle',
  ])
}

async function startSettlementWorker(): Promise<WorkerHandle> {
  return await h.startWorker({
    env: {
      OPTISENSUS_WORKER_ID: 'worker-fairness-settle',
      OPTISENSUS_WORKER_POLL_INTERVAL_MS: '20',
      OPTISENSUS_WORKER_TASK_LIMIT: '1',
      OPTISENSUS_WORKER_TASK_CONCURRENCY: '1',
      OPTISENSUS_WORKER_LEASE_MS: '5000',
    },
  })
}

async function waitTargetSettlement(sc: TaskScenario, targetId: string): Promise<void> {
  await waitFor(
    async () => (countEvents(await h.events(sc, targetId), 'task.budget_settled') === 1 ? true : undefined),
    { label: '排序靠后的目标成功任务完成结算', timeoutMs: 15_000, intervalMs: 20 },
  )
}

async function assertBlockedReservations(
  sc: TaskScenario,
  u: UsageClient,
  ids: readonly string[],
): Promise<void> {
  for (const id of ids) {
    const summary = await u.summary(sc, `?taskId=${id}`)
    assert.ok(summary.reservations.every((entry) => entry.status === 'reserved'))
  }
}

test('结算先筛未结算成功任务再限量，失败、长驻、已租用与排序靠前数据不会饿死后续', async () => {
  const sc = await h.scenario('ic')
  const u = usageClient(h)
  await configureFairness(u, sc)
  const { target, failedIds } = await seedRankedTargets(sc)
  h.simulator.setUsageDetailDelay(5000)
  let slow: WorkerHandle | undefined = await startSlowWorker()
  let worker: WorkerHandle | undefined
  try {
    await driveSlowTarget(sc, target.id)
    await h.stopWorker(slow)
    slow = undefined
    h.simulator.setUsageDetailDelay(0)
    assert.ok(failedIds.length >= 39)
    for (const id of failedIds) assert.ok(id < target.id)
    const { approvalId, leasedId } = await seedBlockedReservations(sc)
    const targetSummary = await u.summary(sc, `?taskId=${target.id}`)
    assert.equal(targetSummary.reservations.length, 2)
    assert.ok(targetSummary.reservations.every((entry) => entry.status === 'reserved'))
    assert.equal(countEvents(await h.events(sc, target.id), 'task.budget_settled'), 0)
    worker = await startSettlementWorker()
    await waitTargetSettlement(sc, target.id)
    await assertTargetSettled(sc, u, target.id)
    await assertBlockedReservations(sc, u, [failedIds[0]!, leasedId, approvalId])
    await sleep(300)
    assert.equal(countEvents(await h.events(sc, target.id), 'task.budget_settled'), 1)
    assert.equal(countEvents(await h.events(sc, failedIds[0]!), 'task.budget_settled'), 0)
  } finally {
    h.simulator.setUsageDetailDelay(0)
    if (worker !== undefined) await h.stopWorker(worker)
    if (slow !== undefined) await h.stopWorker(slow)
  }
})

async function assertDispatchBehindBlockedTasks(
  status: 'awaiting_verification' | 'succeeded',
): Promise<void> {
  const sc = await h.scenario('ic')
  await configureFairness(usageClient(h), sc)
  const blocked = []
  for (let index = 0; index < 3; index += 1) {
    const body = jpegBody('worker-blocked-' + status + '-' + index, { taskKind: 'node_frame' })
    const task = taskOf(await h.createTask(sc, body), 201)
    await setTaskStatusProbe(h.adminUrl, task.id, status)
    blocked.push(task.id)
  }
  const ready = taskOf(
    await h.createTask(sc, jpegBody('worker-behind-' + status, { taskKind: 'node_frame' })),
    201,
  )
  const worker = await startSettlementWorker()
  try {
    await waitTask(h, sc, ready.id, (task) => task.status === 'accepted', '单个名额仍可提交新任务')
    for (const id of blocked) {
      assert.equal((await readTaskLeaseProbe(h.adminUrl, id)).status, status)
      assert.equal(countEvents(await h.events(sc, id), 'task.budget_settled'), 0)
    }
  } finally {
    await h.stopWorker(worker)
    for (const id of [...blocked, ready.id]) await setTaskStatusProbe(h.adminUrl, id, 'failed')
  }
}

test('扫描上限为一时，无可自动查单的待核对任务不得阻塞新任务', () =>
  assertDispatchBehindBlockedTasks('awaiting_verification'))

test('扫描上限为一时，缺少用量回执的成功任务不得独占新任务名额', () =>
  assertDispatchBehindBlockedTasks('succeeded'))

test('结算事件写入失败时整笔结算回滚，解除故障后由下一轮按原回执恢复一次', async () => {
  const sc = await h.scenario('ic')
  const u = usageClient(h)
  await configureFairness(u, sc)
  const task = taskOf(
    await h.createTask(sc, jpegBody('worker-atomic-billing', { taskKind: 'node_frame' })),
    201,
  )
  const worker = await startSettlementWorker()
  try {
    const accepted = await waitTask(h, sc, task.id, (item) => item.status === 'accepted', '原任务受理')
    assert.ok(accepted.executionId)
    await rejectNewSettlementEvents(h.adminUrl, true)
    try {
      h.simulator.complete(accepted.executionId)
      await waitTask(h, sc, task.id, (item) => item.status === 'succeeded', '任务结果已入库')
      await waitFor(() => worker.output().includes('worker.task_failed'), { label: '事件写入故障被触发' })
      const summary = await u.summary(sc, '?taskId=' + task.id)
      assert.deepEqual(
        summary.reservations.map((item) => item.status),
        ['reserved', 'reserved'],
      )
      assert.equal(summary.ledgerEntries.filter((item) => item.kind === 'settle').length, 0)
      assert.equal(countEvents(await h.events(sc, task.id), 'task.budget_settled'), 0)
    } finally {
      await rejectNewSettlementEvents(h.adminUrl, false)
    }
    await waitTargetSettlement(sc, task.id)
    await assertTargetSettled(sc, u, task.id)
    assert.equal(countEvents(await h.events(sc, task.id), 'task.budget_settled'), 1)
  } finally {
    await h.stopWorker(worker)
  }
})
