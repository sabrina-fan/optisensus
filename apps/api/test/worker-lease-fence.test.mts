import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  jpegBody,
  startTaskHarness,
  taskOf,
  type TaskBody,
  type TaskHarness,
  type TaskScenario,
} from './support/tasks-http-harness.mts'
import { usageClient } from './support/usage-http-harness.mts'
import {
  readTaskLeaseProbe,
  setTaskLeaseProbe,
} from '../../../infrastructure/database/support/worker-outbox-recovery-probe.mts'
import { readTaskWorkerState } from '../../../infrastructure/database/support/worker-probe.mts'
import {
  countEvents,
  sleep,
  submissionsFor,
  waitDispatching,
  waitTask,
} from './support/worker-task-helpers.mts'
import { waitFor } from './support/worker-process.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))

type TaskStore = {
  claimTaskLease: (
    id: string,
    owner: string,
    now: Date,
    expiresAt: Date,
  ) => Promise<{ id: string; leaseToken: string | null; version: number } | null>
  renewTaskLease: (
    id: string,
    owner: string,
    expiresAt: Date,
    options?: { readonly token?: string | null; readonly now?: Date },
  ) => Promise<boolean>
  releaseTaskLease: (id: string, owner: string, token?: string | null) => Promise<void>
  transaction: <T>(
    fn: (tx: {
      claimTask: (
        id: string,
        expectedVersion: number,
        data: Record<string, unknown>,
        now: Date,
      ) => Promise<{ version: number } | null>
    }) => Promise<T>,
  ) => Promise<T>
  disconnect: () => Promise<void>
}
type TaskStoreModule = { connectTaskDatabase: (assetsUrl: string) => Promise<TaskStore> }
type UsageClient = ReturnType<typeof usageClient>

let h: TaskHarness
type WorkerHandle = Awaited<ReturnType<typeof h.startWorker>>

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

async function connectTaskStore(): Promise<TaskStore> {
  const mod = (await import(
    pathToFileURL(resolve(root, 'apps/api/dist/task-store.js')).href
  )) as TaskStoreModule
  return await mod.connectTaskDatabase(h.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
}

async function claimFreshLease(taskId: string): Promise<{ token: string; version: number }> {
  const initial = await readTaskLeaseProbe(h.adminUrl, taskId)
  const now = new Date()
  const store = await connectTaskStore()
  try {
    const claimed = await store.claimTaskLease(taskId, 'worker-fence-a', now, new Date(now.getTime() + 5000))
    assert.ok(claimed)
    assert.ok(claimed.leaseToken)
    assert.equal(claimed.version, initial.version + 1)
    const afterClaim = await readTaskLeaseProbe(h.adminUrl, taskId)
    assert.equal(afterClaim.leaseOwner, 'worker-fence-a')
    assert.equal(afterClaim.leaseToken, claimed.leaseToken)
    assert.equal(afterClaim.version, initial.version + 1)
    assert.ok(afterClaim.leaseExpiresAt)
    return { token: claimed.leaseToken, version: claimed.version }
  } finally {
    await store.disconnect()
  }
}

async function assertExpiredLeaseStaysExpired(taskId: string, token: string, expiredAt: Date): Promise<void> {
  const store = await connectTaskStore()
  try {
    const expires = new Date(Date.now() + 5000)
    assert.equal(
      await store.renewTaskLease(taskId, 'worker-fence-a', expires, {
        token,
        now: new Date(),
      }),
      false,
    )
    assert.equal(await store.renewTaskLease(taskId, 'worker-fence-a', expires), false)
    const stillExpired = await readTaskLeaseProbe(h.adminUrl, taskId)
    assert.equal(stillExpired.leaseExpiresAt, expiredAt.toISOString())
  } finally {
    await store.disconnect()
  }
}

async function assertSameNameReentry(
  taskId: string,
  oldLease: { token: string; version: number },
): Promise<{ token: string; version: number }> {
  const store = await connectTaskStore()
  try {
    const reentered = await store.claimTaskLease(
      taskId,
      'worker-fence-a',
      new Date(),
      new Date(Date.now() + 5000),
    )
    assert.ok(reentered)
    assert.ok(reentered.leaseToken)
    assert.notEqual(reentered.leaseToken, oldLease.token)
    assert.equal(reentered.version, oldLease.version + 1)
    assert.equal(
      await store.renewTaskLease(taskId, 'worker-fence-a', new Date(Date.now() + 9000), {
        token: oldLease.token,
        now: new Date(),
      }),
      false,
    )
    await store.releaseTaskLease(taskId, 'worker-fence-a', oldLease.token)
    const afterOldRelease = await readTaskLeaseProbe(h.adminUrl, taskId)
    assert.equal(afterOldRelease.leaseOwner, 'worker-fence-a')
    assert.equal(afterOldRelease.leaseToken, reentered.leaseToken)
    assert.ok(afterOldRelease.leaseExpiresAt)
    assert.equal(
      await store.renewTaskLease(taskId, 'worker-fence-a', new Date(Date.now() + 9000), {
        token: reentered.leaseToken,
        now: new Date(),
      }),
      true,
    )
    return { token: reentered.leaseToken, version: reentered.version }
  } finally {
    await store.disconnect()
  }
}

async function assertWebVersionClaimAndRelease(
  taskId: string,
  lease: { token: string; version: number },
): Promise<void> {
  const store = await connectTaskStore()
  try {
    const current = await readTaskLeaseProbe(h.adminUrl, taskId)
    const webClaim = await store.transaction((tx) =>
      tx.claimTask(taskId, current.version, { status: 'ready' }, new Date()),
    )
    assert.ok(webClaim, '无租约网页操作只按版本条件更新')
    assert.equal(webClaim.version, current.version + 1)
    await store.releaseTaskLease(taskId, 'worker-fence-a', lease.token)
    const released = await readTaskLeaseProbe(h.adminUrl, taskId)
    assert.equal(released.leaseOwner, null)
    assert.equal(released.leaseToken, null)
    assert.equal(released.leaseExpiresAt, null)
  } finally {
    await store.disconnect()
  }
}

test('任务租约带 token 与版本条件，过期续期不复活且旧 token 不清新租约', async () => {
  const sc = await h.scenario('ic')
  const created = taskOf(await h.createTask(sc, jpegBody('worker-fence-store-1')), 201)
  const claimed = await claimFreshLease(created.id)
  const expiredAt = new Date(Date.now() - 1000)
  await setTaskLeaseProbe(h.adminUrl, created.id, {
    owner: 'worker-fence-a',
    token: claimed.token,
    expiresAt: expiredAt,
  })
  await assertExpiredLeaseStaysExpired(created.id, claimed.token, expiredAt)
  const reentered = await assertSameNameReentry(created.id, claimed)
  await assertWebVersionClaimAndRelease(created.id, reentered)
})

async function configureUsage(
  sc: TaskScenario,
  model: string,
  limits: { fee: number; duration: number },
  estimate: { feeEstimate: number; durationEstimate: number },
): Promise<UsageClient> {
  const u = usageClient(h)
  await u.configure(sc, {
    model,
    taskKind: 'node_frame',
    limits,
    terms: estimate,
  })
  return u
}

async function assertNoStaleSettlement(sc: TaskScenario, u: UsageClient, taskId: string): Promise<void> {
  const stillReserved = await u.summary(sc, `?taskId=${taskId}`)
  assert.equal(stillReserved.reservations.length, 2)
  assert.ok(stillReserved.reservations.every((entry) => entry.status === 'reserved'))
  assert.equal(stillReserved.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 0)
  assert.equal(countEvents(await h.events(sc, taskId), 'task.budget_settled'), 0)
}

async function runStaleUsageWorker(sc: TaskScenario, u: UsageClient, taskId: string): Promise<void> {
  h.simulator.setUsageDetailDelay(1200)
  const stale = await h.startWorker({
    env: {
      OPTISENSUS_WORKER_ID: 'worker-stale-usage',
      OPTISENSUS_WORKER_POLL_INTERVAL_MS: '20',
      OPTISENSUS_WORKER_LEASE_MS: '30000',
    },
  })
  try {
    const accepted = await waitTask(h, sc, taskId, (task) => task.status === 'accepted', '任务受理')
    assert.ok(accepted.executionId)
    h.simulator.complete(accepted.executionId)
    await waitTask(h, sc, taskId, (task) => task.status === 'succeeded', '任务先完成终态')
    const lease = await readTaskLeaseProbe(h.adminUrl, taskId)
    assert.equal(lease.status, 'succeeded')
    await setTaskLeaseProbe(h.adminUrl, taskId, {
      owner: 'worker-stale-usage',
      token: `other-${lease.leaseToken ?? 'none'}`,
      expiresAt: new Date(Date.now() + 60_000),
    })
    await sleep(2000)
    await assertNoStaleSettlement(sc, u, taskId)
  } finally {
    await h.stopWorker(stale)
    h.simulator.setUsageDetailDelay(0)
  }
}

async function assertFreshSettlement(sc: TaskScenario, u: UsageClient, taskId: string): Promise<void> {
  h.simulator.setUsageDetailDelay(0)
  await setTaskLeaseProbe(h.adminUrl, taskId, { owner: null, token: null, expiresAt: null })
  const fresh = await h.startWorker({
    env: {
      OPTISENSUS_WORKER_ID: 'worker-fresh-usage',
      OPTISENSUS_WORKER_POLL_INTERVAL_MS: '20',
      OPTISENSUS_WORKER_LEASE_MS: '5000',
    },
  })
  try {
    await waitFor(
      async () => (countEvents(await h.events(sc, taskId), 'task.budget_settled') === 1 ? true : undefined),
      { label: '新 Worker 结算任务预算', timeoutMs: 10_000 },
    )
    const settled = await u.summary(sc, `?taskId=${taskId}`)
    assert.ok(settled.reservations.every((entry) => entry.status === 'settled'))
    assert.deepEqual(settled.ledgerEntries.map((entry) => entry.kind).sort(), [
      'reserve',
      'reserve',
      'settle',
      'settle',
    ])
    await sleep(300)
    assert.equal(countEvents(await h.events(sc, taskId), 'task.budget_settled'), 1)
  } finally {
    await h.stopWorker(fresh)
  }
}

test('计量结果返回时租约已丢失则旧请求不结算且后续任务只结算一次', async () => {
  const sc = await h.scenario('cy')
  const u = await configureUsage(
    sc,
    'worker-fence-usage-model',
    { fee: 1000, duration: 2000 },
    { feeEstimate: 300, durationEstimate: 1000 },
  )
  const body = jpegBody('worker-fence-usage-1', { taskKind: 'node_frame' })
  const created = taskOf(await h.createTask(sc, body), 201)
  await runStaleUsageWorker(sc, u, created.id)
  await assertFreshSettlement(sc, u, created.id)
})

async function startSameNameWorker(): Promise<WorkerHandle> {
  return await h.startWorker({
    env: {
      OPTISENSUS_WORKER_ID: 'worker-same-name',
      OPTISENSUS_WORKER_POLL_INTERVAL_MS: '20',
      OPTISENSUS_WORKER_LEASE_MS: '5000',
    },
  })
}

async function expireDispatchedLease(taskId: string): Promise<void> {
  await waitDispatching(h, taskId, '首个同名 Worker 提交中')
  const lease = await readTaskLeaseProbe(h.adminUrl, taskId)
  assert.equal(lease.leaseOwner, 'worker-same-name')
  assert.ok(lease.leaseToken)
  await setTaskLeaseProbe(h.adminUrl, taskId, {
    owner: 'worker-same-name',
    token: lease.leaseToken,
    expiresAt: new Date(Date.now() - 1000),
  })
}

async function waitReentryAccepted(sc: TaskScenario, taskId: string): Promise<string> {
  const accepted = await waitTask(h, sc, taskId, (task) => task.status === 'accepted', '同名重入接管')
  assert.ok(accepted.executionId)
  h.simulator.complete(accepted.executionId)
  await waitTask(h, sc, taskId, (task) => task.status === 'succeeded', '重入后完成')
  await waitFor(
    async () => (countEvents(await h.events(sc, taskId), 'task.budget_settled') === 1 ? true : undefined),
    { label: '重入后预算结算', timeoutMs: 10_000 },
  )
  await sleep(3500)
  return accepted.executionId
}

async function assertReentryResult(
  sc: TaskScenario,
  u: UsageClient,
  taskId: string,
  body: TaskBody,
  executionId: string,
): Promise<void> {
  const done = taskOf(await h.getTask(sc, taskId), 200)
  assert.equal(done.status, 'succeeded')
  assert.equal(done.executionId, executionId)
  assert.equal(done.attempts, 1)
  assert.equal(submissionsFor(h, body), 1)
  const events = await h.events(sc, taskId)
  assert.equal(countEvents(events, 'task.dispatch_started'), 1)
  assert.equal(countEvents(events, 'task.lookup_found'), 1)
  assert.equal(countEvents(events, 'task.submitted'), 0)
  assert.equal(countEvents(events, 'task.terminal'), 1)
  assert.equal(countEvents(events, 'task.budget_settled'), 1)
  const summary = await u.summary(sc, `?taskId=${taskId}`)
  assert.ok(summary.reservations.every((entry) => entry.status === 'settled'))
  assert.deepEqual(summary.ledgerEntries.map((entry) => entry.kind).sort(), [
    'reserve',
    'reserve',
    'settle',
    'settle',
  ])
  const state = await readTaskWorkerState(h.adminUrl, taskId)
  assert.equal(state.status, 'succeeded')
  assert.equal(state.leaseOwner, null)
  assert.equal(state.leaseExpiresAt, null)
}

test('同名 Worker 失效后重入，旧提交回执不覆盖新执行且只结算一次', async () => {
  const sc = await h.scenario('jm')
  const u = await configureUsage(
    sc,
    'worker-fence-reentry-model',
    { fee: 1000, duration: 2000 },
    { feeEstimate: 300, durationEstimate: 1000 },
  )
  const body = jpegBody('worker-fence-reentry-1', { taskKind: 'node_frame' })
  const created = taskOf(await h.createTask(sc, body), 201)
  h.simulator.delayNextSubmit(3000)
  const first = await startSameNameWorker()
  let second: WorkerHandle | undefined
  try {
    await expireDispatchedLease(created.id)
    second = await startSameNameWorker()
    const executionId = await waitReentryAccepted(sc, created.id)
    await assertReentryResult(sc, u, created.id, body, executionId)
  } finally {
    if (second !== undefined) await h.stopWorker(second)
    await h.stopWorker(first)
  }
})
