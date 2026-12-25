import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { jpegBody, startTaskHarness, taskOf, type TaskHarness } from './support/tasks-http-harness.mts'
import { readTaskWorkerState, setTaskLease } from '../../../infrastructure/database/support/worker-probe.mts'
import { runConcurrentWorkers, runGraceTimeoutRecovery } from './support/worker-recovery-flow.mts'
import { sleep, submissionsFor, waitDispatching, waitTask } from './support/worker-task-helpers.mts'
import { waitFor } from './support/worker-process.mts'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

test('未过期的任务租约不被抢占，过期后 Worker 接管推进', async () => {
  const sc = await h.scenario('ic')
  const body = jpegBody('worker-lease-1', { taskKind: 'node_frame' })
  const created = taskOf(await h.createTask(sc, body), 201)
  await setTaskLease(h.adminUrl, created.id, {
    owner: 'other-worker',
    expiresAt: new Date(Date.now() + 2500),
  })
  const worker = await h.startWorker({ env: { OPTISENSUS_WORKER_LEASE_MS: '500' } })
  try {
    await sleep(400)
    const held = await readTaskWorkerState(h.adminUrl, created.id)
    assert.equal(held.status, 'ready')
    assert.equal(held.localAttempts, 0)
    assert.equal(held.leaseOwner, 'other-worker')
    assert.equal(submissionsFor(h, body), 0)
    await setTaskLease(h.adminUrl, created.id, {
      owner: 'other-worker',
      expiresAt: new Date(Date.now() - 1000),
    })
    const accepted = await waitTask(h, sc, created.id, (task) => task.status === 'accepted', '过期租约接管')
    assert.equal(accepted.attempts, 1)
    assert.equal(submissionsFor(h, body), 1)
    const released = await waitFor(
      async () => {
        const state = await readTaskWorkerState(h.adminUrl, created.id)
        return state.leaseOwner === null && state.leaseExpiresAt === null ? state : undefined
      },
      { label: '任务租约释放', timeoutMs: 5000 },
    )
    assert.equal(released.leaseOwner, null)
    assert.equal(released.leaseExpiresAt, null)
    assert.equal(released.localAttempts, 1)
  } finally {
    await h.stopWorker(worker)
  }
})

test('空闲 Worker 收到 SIGTERM 优雅停机退出码 0 并记录停止', async () => {
  const worker = await h.startWorker()
  const exit = await worker.stop({ timeoutMs: 5000 })
  assert.equal(exit.timedOut, false)
  assert.equal(exit.code, 0)
  assert.equal(exit.signal, null)
  assert.match(worker.output(), /"event":"worker\.stopped"/u)
})

test('处理中任务在停机宽限内完成并释放租约', async () => {
  const sc = await h.scenario('cy')
  const body = jpegBody('worker-grace-1')
  const created = taskOf(await h.createTask(sc, body), 201)
  h.simulator.delayNextSubmit(1200)
  const worker = await h.startWorker({
    env: {
      OPTISENSUS_WORKER_LEASE_MS: '5000',
      OPTISENSUS_WORKER_SHUTDOWN_GRACE_MS: '3000',
    },
  })
  try {
    await waitDispatching(h, created.id, '任务进入提交中')
    const exit = await worker.stop({ timeoutMs: 8000 })
    assert.equal(exit.code, 0)
    assert.equal(exit.timedOut, false)
    const accepted = taskOf(await h.getTask(sc, created.id), 200)
    assert.equal(accepted.status, 'accepted')
    assert.equal(accepted.attempts, 1)
    assert.equal(submissionsFor(h, body), 1)
    const state = await readTaskWorkerState(h.adminUrl, created.id)
    assert.equal(state.leaseOwner, null)
    assert.equal(state.leaseExpiresAt, null)
    assert.match(worker.output(), /"event":"worker\.stopped"/u)
  } finally {
    await worker.stop({ timeoutMs: 2000 }).catch(() => undefined)
  }
})

test('超过停机宽限后退出码 0，租约自然过期由另一 Worker 接管且不产生第二个平台执行', async () => {
  await runGraceTimeoutRecovery(h)
})

test('两个 Worker 并发推进同一批任务只提交一次且预算只结算一次', async () => {
  await runConcurrentWorkers(h)
})
