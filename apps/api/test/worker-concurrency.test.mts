import type * as AssetOutbox from '../src/asset-store-outbox.ts'
import type * as JmOutbox from '../src/jm-store-outbox.ts'
import { connectGeneratedClient } from '@optisensus/database'
import { afterQuery } from './support/worker-outbox-recovery-checks.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { jpegBody, startTaskHarness, taskOf, type TaskHarness } from './support/tasks-http-harness.mts'
import { identityConfig, publicKey } from './support/identity-http-fixtures.mts'
import { startAssetsPlatformStub, type AssetsPlatformStub } from './support/assets-platform-stub.mts'
import {
  readAssetOutboxRecovery,
  readJmOutboxRecovery,
  seedAssetOutboxRecovery,
  seedJmOutboxRecovery,
} from '../../../infrastructure/database/support/worker-outbox-recovery-probe.mts'
import { readTaskWorkerState } from '../../../infrastructure/database/support/worker-probe.mts'
import {
  sleep,
  submissionsFor,
  taskState,
  waitDispatching,
  waitTask,
} from './support/worker-task-helpers.mts'
import { waitFor } from './support/worker-process.mts'
import {
  startPlatformProxy,
  type PlatformProxy,
  type PlatformProxyGate,
} from './support/worker-platform-proxy.mts'

const workspaceId = 'ws-worker-concurrency'

let h: TaskHarness
let stub: AssetsPlatformStub
let proxy: PlatformProxy

before(async () => {
  h = await startTaskHarness()
  stub = await startAssetsPlatformStub({ ...identityConfig, publicKey })
  proxy = await startPlatformProxy({ simulatorUrl: h.simulator.url, assetsUrl: stub.url })
})

after(async () => {
  await proxy?.close()
  await stub?.close()
  await h?.close()
})

function seedAssetHold(holderId: string, outboxId: string): string {
  const versionId = stub.seedUnregisteredVersion({
    ownerNamespace: identityConfig.ownerNamespace,
    bytes: Buffer.from(`synthetic-${outboxId}`),
    contentType: 'image/png',
    fileName: `${outboxId}.png`,
  })
  assert.equal(stub.seedHold(versionId, holderId), true)
  return versionId
}

function holdGate(versionId: string, holderId: string): PlatformProxyGate {
  const suffix = `/v1/storage/assets/${encodeURIComponent(versionId)}/holds/${encodeURIComponent(holderId)}`
  return proxy.gate(({ method, pathname }) => method === 'DELETE' && pathname === suffix)
}

test('慢任务等待提交回执时同 Worker 仍独立并发释放 asset hold', async () => {
  const sc = await h.scenario('ic')
  const holderId = 'holder-proxy-slow-release'
  const outboxId = 'outbox-proxy-slow-release'
  const versionId = seedAssetHold(holderId, outboxId)
  await seedAssetOutboxRecovery(h.adminUrl, {
    id: outboxId,
    workspaceId,
    ownerNamespace: identityConfig.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    workbench: 'ic',
  })
  const body = jpegBody('worker-proxy-slow-task', { taskKind: 'node_frame' })
  const created = taskOf(await h.createTask(sc, body), 201)
  h.simulator.delayNextSubmit(3000)
  const worker = await h.startWorker({
    env: {
      TC_PLATFORM_BASE_URL: proxy.url,
      OPTISENSUS_WORKER_ID: 'worker-proxy-slow',
      OPTISENSUS_WORKER_POLL_INTERVAL_MS: '20',
      OPTISENSUS_WORKER_LEASE_MS: '5000',
      OPTISENSUS_WORKER_TASK_CONCURRENCY: '1',
      OPTISENSUS_WORKER_OUTBOX_CONCURRENCY: '2',
    },
  })
  try {
    await waitDispatching(h, created.id, '慢任务进入提交中')
    const released = await waitFor(
      async () => {
        const row = await readAssetOutboxRecovery(h.adminUrl, outboxId)
        return row?.status === 'done' ? row : undefined
      },
      { label: '慢任务提交期间持有被释放', timeoutMs: 1500, intervalMs: 20 },
    )
    assert.equal(released.leaseOwner, null)
    assert.equal(released.leaseToken, null)
    assert.equal(stub.isHeld(versionId, holderId), false)
    const duringSubmit = await taskState(h, sc, created.id)
    assert.equal(duringSubmit.status, 'dispatching')
    assert.equal(duringSubmit.attempts, 1)

    const accepted = await waitTask(h, sc, created.id, (task) => task.status === 'accepted', '慢任务最终受理')
    assert.ok(accepted.executionId)
    assert.equal(submissionsFor(h, body), 1)
  } finally {
    await h.stopWorker(worker)
  }
})

test('任务并发有界：达到并发上限后后续任务等待，不并发提交超过配置数', async () => {
  const sc = await h.scenario('cy')
  const bodies = [0, 1, 2].map((index) =>
    jpegBody(`worker-bounded-task-${index}`, { taskKind: 'node_frame' }),
  )
  const tasks = await Promise.all(bodies.map(async (body) => taskOf(await h.createTask(sc, body), 201)))
  for (let index = 0; index < 3; index += 1) h.simulator.delayNextSubmit(1800)
  const worker = await h.startWorker({
    env: {
      OPTISENSUS_WORKER_ID: 'worker-bounded-tasks',
      OPTISENSUS_WORKER_POLL_INTERVAL_MS: '20',
      OPTISENSUS_WORKER_LEASE_MS: '5000',
      OPTISENSUS_WORKER_TASK_LIMIT: '5',
      OPTISENSUS_WORKER_TASK_CONCURRENCY: '2',
    },
  })
  try {
    await waitFor(
      async () => {
        const states = await Promise.all(tasks.map((task) => readTaskWorkerState(h.adminUrl, task.id)))
        return states.filter((state) => state.status === 'dispatching').length === 2 ? states : undefined
      },
      { label: '两个任务并发提交', timeoutMs: 8000, intervalMs: 20 },
    )
    await sleep(500)
    const during = await Promise.all(tasks.map((task) => readTaskWorkerState(h.adminUrl, task.id)))
    assert.equal(during.filter((state) => state.status === 'dispatching').length, 2)
    const waiting = during.filter((state) => state.status === 'ready')
    assert.equal(waiting.length, 1)
    assert.equal(waiting[0]?.localAttempts, 0)

    for (const task of tasks) {
      await waitTask(h, sc, task.id, (view) => view.status === 'accepted', '并发任务受理')
    }
    for (const body of bodies) assert.equal(submissionsFor(h, body), 1)
  } finally {
    await h.stopWorker(worker)
  }
})

type OutboxCase = {
  readonly holderA: string
  readonly holderB: string
  readonly holderD: string
  readonly holderJ: string
  readonly outboxA: string
  readonly outboxB: string
  readonly outboxD: string
  readonly outboxJ: string
  readonly versionA: string
  readonly versionB: string
  readonly versionD: string
  readonly versionJ: string
  readonly gateA: PlatformProxyGate
  readonly gateB: PlatformProxyGate
}

async function seedOutboxCase(): Promise<OutboxCase> {
  const holderA = 'holder-proxy-gate-a'
  const holderB = 'holder-proxy-gate-b'
  const holderD = 'holder-proxy-gate-d'
  const holderJ = 'holder-proxy-gate-jm'
  const outboxA = 'outbox-proxy-gate-asset-a'
  const outboxB = 'outbox-proxy-gate-asset-b'
  const outboxD = 'outbox-proxy-gate-asset-d'
  const outboxJ = 'outbox-proxy-gate-jm-j'
  const versionA = seedAssetHold(holderA, outboxA)
  const versionB = seedAssetHold(holderB, outboxB)
  const versionD = seedAssetHold(holderD, outboxD)
  const versionJ = seedAssetHold(holderJ, outboxJ)
  for (const [id, versionId, holderId] of [
    [outboxA, versionA, holderA],
    [outboxB, versionB, holderB],
    [outboxD, versionD, holderD],
  ] as const) {
    await seedAssetOutboxRecovery(h.adminUrl, {
      id,
      workspaceId,
      ownerNamespace: identityConfig.ownerNamespace,
      platformVersionId: versionId,
      holderId,
      workbench: 'ic',
    })
  }
  await seedJmOutboxRecovery(h.adminUrl, {
    id: outboxJ,
    workspaceId,
    ownerNamespace: identityConfig.ownerNamespace,
    platformVersionId: versionJ,
    holderId: holderJ,
    workbench: 'jm',
  })
  return {
    holderA,
    holderB,
    holderD,
    holderJ,
    outboxA,
    outboxB,
    outboxD,
    outboxJ,
    versionA,
    versionB,
    versionD,
    versionJ,
    gateA: holdGate(versionA, holderA),
    gateB: holdGate(versionB, holderB),
  }
}

async function startOutboxConcurrencyWorker() {
  return await h.startWorker({
    env: {
      TC_PLATFORM_BASE_URL: proxy.url,
      OPTISENSUS_WORKER_ID: 'worker-outbox-concurrency',
      OPTISENSUS_WORKER_POLL_INTERVAL_MS: '10',
      OPTISENSUS_WORKER_LEASE_MS: '5000',
      OPTISENSUS_WORKER_OUTBOX_LIMIT: '25',
      OPTISENSUS_WORKER_OUTBOX_CONCURRENCY: '2',
      OPTISENSUS_WORKER_TASK_CONCURRENCY: '1',
    },
  })
}

async function waitAssetOutboxDone(outboxId: string, label: string) {
  return await waitFor(
    async () => {
      const row = await readAssetOutboxRecovery(h.adminUrl, outboxId)
      return row?.status === 'done' ? row : undefined
    },
    { label, timeoutMs: 5000, intervalMs: 20 },
  )
}

async function waitJmOutboxDone(outboxId: string, label: string) {
  return await waitFor(
    async () => {
      const row = await readJmOutboxRecovery(h.adminUrl, outboxId)
      return row?.status === 'done' ? row : undefined
    },
    { label, timeoutMs: 5000, intervalMs: 20 },
  )
}

async function assertJmUnaffected(c: OutboxCase): Promise<void> {
  const jmDone = await waitJmOutboxDone(c.outboxJ, 'JM hold 在 asset 慢释放期间独立完成')
  assert.equal(jmDone.lastErrorCode, null)
  assert.equal(stub.isHeld(c.versionJ, c.holderJ), false)
}

async function assertAssetConcurrencyBlocked(c: OutboxCase): Promise<void> {
  const heldA = await readAssetOutboxRecovery(h.adminUrl, c.outboxA)
  const heldB = await readAssetOutboxRecovery(h.adminUrl, c.outboxB)
  const waitingD = await readAssetOutboxRecovery(h.adminUrl, c.outboxD)
  assert.equal(heldA?.status, 'pending')
  assert.ok(heldA?.leaseOwner)
  assert.equal(heldB?.status, 'pending')
  assert.ok(heldB?.leaseOwner)
  assert.equal(waitingD?.status, 'pending')
  assert.equal(waitingD?.attempts, 0)
  assert.equal(waitingD?.leaseOwner, null)
  assert.equal(stub.isHeld(c.versionA, c.holderA), true)
  assert.equal(stub.isHeld(c.versionB, c.holderB), true)
  assert.equal(stub.isHeld(c.versionD, c.holderD), true)
}

async function assertProgressAfterReleasingA(c: OutboxCase): Promise<void> {
  c.gateA.release()
  const doneA = await waitAssetOutboxDone(c.outboxA, 'A 释放完成')
  assert.ok(doneA.completedAt)
  const doneD = await waitAssetOutboxDone(c.outboxD, 'A 完成后第三行 D 获得并发名额')
  assert.ok(doneD.completedAt)
  assert.equal(stub.isHeld(c.versionA, c.holderA), false)
  assert.equal(stub.isHeld(c.versionD, c.holderD), false)
  const stillB = await readAssetOutboxRecovery(h.adminUrl, c.outboxB)
  assert.equal(stillB?.status, 'pending')
  assert.ok(stillB?.leaseOwner)
  assert.equal(stub.isHeld(c.versionB, c.holderB), true)
}

test('Outbox 并发有界且 asset 与 jm 类型独立，慢释放不阻塞其他类型与其他行', async () => {
  const c = await seedOutboxCase()
  const worker = await startOutboxConcurrencyWorker()
  try {
    await Promise.all([c.gateA.started, c.gateB.started])
    await assertJmUnaffected(c)
    await assertAssetConcurrencyBlocked(c)
    await assertProgressAfterReleasingA(c)
    c.gateB.release()
    const doneB = await waitAssetOutboxDone(c.outboxB, 'B 释放完成')
    assert.ok(doneB.completedAt)
    assert.equal(stub.isHeld(c.versionB, c.holderB), false)
  } finally {
    c.gateA.release()
    c.gateB.release()
    await h.stopWorker(worker)
  }
})

test('优雅停机等待在途任务完成且不再领取新任务', async () => {
  const sc = await h.scenario('jm')
  const firstBody = jpegBody('worker-graceful-first', { taskKind: 'node_frame' })
  const secondBody = jpegBody('worker-graceful-second', { taskKind: 'node_frame' })
  const first = taskOf(await h.createTask(sc, firstBody), 201)
  const second = taskOf(await h.createTask(sc, secondBody), 201)
  h.simulator.delayNextSubmit(800)
  const worker = await h.startWorker({
    env: {
      OPTISENSUS_WORKER_ID: 'worker-graceful-stop',
      OPTISENSUS_WORKER_POLL_INTERVAL_MS: '20',
      OPTISENSUS_WORKER_LEASE_MS: '5000',
      OPTISENSUS_WORKER_TASK_LIMIT: '5',
      OPTISENSUS_WORKER_TASK_CONCURRENCY: '1',
      OPTISENSUS_WORKER_SHUTDOWN_GRACE_MS: '5000',
    },
  })
  try {
    await waitDispatching(h, first.id, '首个任务提交中')
    const exit = await worker.stop({ signal: 'SIGTERM', timeoutMs: 6000 })
    assert.equal(exit.timedOut, false)
    assert.equal(exit.code, 0)
    const accepted = await waitTask(h, sc, first.id, (task) => task.status === 'accepted', '在途任务完成')
    assert.ok(accepted.executionId)
    assert.equal(submissionsFor(h, firstBody), 1)
    const waiting = await taskState(h, sc, second.id)
    assert.equal(waiting.status, 'ready')
    assert.equal(waiting.attempts, 0)
    assert.equal(submissionsFor(h, secondBody), 0)
  } finally {
    await h.stopWorker(worker)
  }
})

for (const kind of ['asset', 'jm'] as const) {
  test(`${kind} 出箱认领回读前同名 Worker 到期重领，旧调用不能拿到新令牌`, async () => {
    const id = `outbox-fence-${kind}`
    const seed = kind === 'asset' ? seedAssetOutboxRecovery : seedJmOutboxRecovery
    await seed(h.adminUrl, {
      id,
      workspaceId: 'ws-fence',
      ownerNamespace: 'ns-fence',
      platformVersionId: 'v-fence',
      holderId: id,
    })
    const env = h.space.runtimeEnv
    const url = kind === 'asset' ? env.OPTISENSUS_ASSETS_DATABASE_URL : env.OPTISENSUS_JM_DATABASE_URL
    const client = await connectGeneratedClient('business', url!)
    try {
      const { outboxStoreOperations } = (await import(
        new URL(`../dist/${kind}-store-outbox.js`, import.meta.url).href
      )) as typeof AssetOutbox | typeof JmOutbox
      const owner = 'same-worker'
      const now = new Date()
      const expiry = new Date(now.getTime() + 1000)
      const winner = outboxStoreOperations(client)
      let token: string | undefined
      const delayed = afterQuery(client, 'updateMany', async () => {
        const fresh = await winner.claimOutboxLease(id, owner, expiry, new Date(expiry.getTime() + 60000))
        assert.ok(fresh?.leaseToken)
        token = fresh.leaseToken
      })
      const first = outboxStoreOperations(delayed)
      assert.equal(await first.claimOutboxLease(id, owner, now, expiry), null)
      assert.ok(token)
      const extended = new Date(expiry.getTime() + 120000)
      assert.equal(await winner.renewOutboxLease(id, owner, expiry, extended, token), true)
    } finally {
      await client.$disconnect()
    }
  })
}
