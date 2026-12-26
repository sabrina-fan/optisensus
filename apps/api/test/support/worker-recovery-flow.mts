import assert from 'node:assert/strict'
import {
  jpegBody,
  taskOf,
  type TaskHarness,
  type TaskScenario,
  type TaskView,
} from './tasks-http-harness.mts'
import { usageClient, type UsageClient } from './usage-http-harness.mts'
import { readTaskWorkerState } from '../../../../infrastructure/database/support/worker-probe.mts'
import { waitFor } from './worker-process.mts'
import {
  countEvents,
  lookupKey,
  sleep,
  submissionsFor,
  waitDispatching,
  waitTask,
} from './worker-task-helpers.mts'

async function assertStuckAfterShutdown(h: TaskHarness, taskId: string, workerId: string): Promise<void> {
  const stuck = await readTaskWorkerState(h.adminUrl, taskId)
  assert.equal(stuck.status, 'dispatching')
  assert.equal(stuck.localAttempts, 1)
  assert.equal(stuck.leaseOwner, workerId)
  assert.ok(stuck.leaseExpiresAt)
}

async function assertSecondWorkerTakeover(
  h: TaskHarness,
  sc: TaskScenario,
  body: ReturnType<typeof jpegBody>,
  taskId: string,
): Promise<void> {
  const second = await h.startWorker({
    env: {
      OPTISENSUS_WORKER_ID: 'worker-grace-second',
      OPTISENSUS_WORKER_LEASE_MS: '5000',
    },
  })
  try {
    const accepted = await waitTask(h, sc, taskId, (task) => task.status === 'accepted', '租约过期后接管')
    assert.equal(accepted.attempts, 1)
    assert.ok(accepted.executionId)
    await waitFor(() => (submissionsFor(h, body) === 1 ? true : undefined), {
      label: '提交请求记录',
      timeoutMs: 5000,
    })
    assert.equal(lookupKey(h, sc, body.intentKey)?.executionId, accepted.executionId)
    const finalState = await waitFor(
      async () => {
        const state = await readTaskWorkerState(h.adminUrl, taskId)
        return state.leaseOwner === null && state.leaseExpiresAt === null ? state : undefined
      },
      { label: '第二 Worker 释放任务租约', timeoutMs: 5000 },
    )
    assert.equal(finalState.localAttempts, 1)
    assert.equal(finalState.leaseOwner, null)
    h.simulator.complete(accepted.executionId)
    const done = await waitTask(h, sc, taskId, (task) => task.status === 'succeeded', '接管后终态')
    assert.equal(done.executionId, accepted.executionId)
    const events = await h.events(sc, taskId)
    assert.equal(countEvents(events, 'task.dispatch_started'), 1)
    assert.equal(countEvents(events, 'task.lookup_found'), 1)
    assert.equal(countEvents(events, 'task.submitted'), 0)
    assert.equal(countEvents(events, 'task.terminal'), 1)
  } finally {
    await h.stopWorker(second)
  }
}

export async function runGraceTimeoutRecovery(h: TaskHarness): Promise<void> {
  const sc = await h.scenario('jm')
  const body = jpegBody('worker-grace-timeout-1', { taskKind: 'node_frame' })
  const created = taskOf(await h.createTask(sc, body), 201)
  h.simulator.delayNextSubmit(1500)
  const first = await h.startWorker({
    env: {
      OPTISENSUS_WORKER_ID: 'worker-grace-first',
      OPTISENSUS_WORKER_LEASE_MS: '700',
      OPTISENSUS_WORKER_SHUTDOWN_GRACE_MS: '100',
    },
  })
  try {
    await waitDispatching(h, created.id, '首个 Worker 进入提交中')
    const exit = await first.stop({ timeoutMs: 5000 })
    assert.equal(exit.code, 0)
    assert.match(first.output(), /"event":"worker\.shutdown_timeout"/u)
    await assertStuckAfterShutdown(h, created.id, 'worker-grace-first')
    await assertSecondWorkerTakeover(h, sc, body, created.id)
  } finally {
    await first.stop({ timeoutMs: 1000 }).catch(() => undefined)
  }
}

type ConcurrencySetup = {
  readonly sc: TaskScenario
  readonly u: UsageClient
  readonly bodies: ReturnType<typeof jpegBody>[]
  readonly created: TaskView[]
}

async function prepareConcurrency(h: TaskHarness): Promise<ConcurrencySetup> {
  const sc = await h.scenario('cy')
  const u = usageClient(h)
  await u.configure(sc, {
    model: 'worker-concurrency-model',
    taskKind: 'node_frame',
    limits: { fee: 2000, duration: 5000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  const bodies = Array.from({ length: 3 }, (_, index) =>
    jpegBody(`worker-concurrent-${index}`, { taskKind: 'node_frame' }),
  )
  const created: TaskView[] = []
  for (const body of bodies) created.push(taskOf(await h.createTask(sc, body), 201))
  return { sc, u, bodies, created }
}

async function assertConcurrentAccepted(input: ConcurrencySetup, h: TaskHarness): Promise<TaskView[]> {
  const acceptedList: TaskView[] = []
  for (let index = 0; index < input.created.length; index += 1) {
    const task = input.created[index]!
    const body = input.bodies[index]!
    const accepted = await waitTask(h, input.sc, task.id, (value) => value.status === 'accepted', '并发受理')
    acceptedList.push(accepted)
    assert.equal(accepted.attempts, 1)
    assert.equal(submissionsFor(h, body), 1)
    assert.equal(lookupKey(h, input.sc, body.intentKey)?.executionId, accepted.executionId)
  }
  return acceptedList
}

async function assertTaskSettledOnce(h: TaskHarness, input: ConcurrencySetup, task: TaskView): Promise<void> {
  const done = await waitTask(h, input.sc, task.id, (value) => value.status === 'succeeded', '并发终态')
  assert.equal(done.progress, 100)
  await waitFor(
    async () =>
      countEvents(await h.events(input.sc, task.id), 'task.budget_settled') === 1 ? true : undefined,
    { label: 'Worker 完成预算结算', timeoutMs: 10_000 },
  )
  const events = await h.events(input.sc, task.id)
  assert.equal(countEvents(events, 'task.submitted'), 1)
  assert.equal(countEvents(events, 'task.terminal'), 1)
  assert.equal(countEvents(events, 'task.budget_reserved'), 1)
  assert.equal(countEvents(events, 'task.budget_settled'), 1)
  const summary = await input.u.summary(input.sc, `?taskId=${task.id}`)
  assert.equal(summary.reservations.length, 2)
  assert.ok(summary.reservations.every((entry) => entry.status === 'settled'))
  assert.deepEqual(summary.ledgerEntries.map((entry) => entry.kind).sort(), [
    'reserve',
    'reserve',
    'settle',
    'settle',
  ])
}

export async function runConcurrentWorkers(h: TaskHarness): Promise<void> {
  const input = await prepareConcurrency(h)
  const workers = await Promise.all([
    h.startWorker({
      env: {
        OPTISENSUS_WORKER_ID: 'worker-concurrent-a',
        OPTISENSUS_WORKER_POLL_INTERVAL_MS: '10',
        OPTISENSUS_WORKER_LEASE_MS: '2000',
      },
    }),
    h.startWorker({
      env: {
        OPTISENSUS_WORKER_ID: 'worker-concurrent-b',
        OPTISENSUS_WORKER_POLL_INTERVAL_MS: '10',
        OPTISENSUS_WORKER_LEASE_MS: '2000',
      },
    }),
  ])
  try {
    const acceptedList = await assertConcurrentAccepted(input, h)
    for (const accepted of acceptedList) h.simulator.complete(accepted.executionId!)
    for (const task of input.created) await assertTaskSettledOnce(h, input, task)
    await sleep(200)
    for (const task of input.created) {
      const events = await h.events(input.sc, task.id)
      assert.equal(countEvents(events, 'task.budget_settled'), 1)
    }
  } finally {
    await Promise.all(workers.map((worker) => h.stopWorker(worker)))
  }
}
