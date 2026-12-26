import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  readJmOutboxRecovery,
  seedJmOutboxRecovery,
  setJmOutboxLeaseProbe,
} from '../../../infrastructure/database/support/worker-outbox-recovery-probe.mts'
import { startWorkerOutboxHarness, type WorkerOutboxHarness } from './support/worker-outbox-harness.mts'
import { waitFor } from './support/worker-process.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const workspaceId = 'ws-worker-outbox-recovery'
const leaseMs = 5000
const fault = { status: 503, code: 'PLATFORM_UNAVAILABLE' }

type OutboxLease = { readonly owner: string; readonly token: string | null }
type JmStore = {
  claimOutboxLease: (
    id: string,
    owner: string,
    now: Date,
    expiresAt: Date,
  ) => Promise<{ id: string; leaseToken: string | null } | null>
  renewOutboxLease: (
    id: string,
    owner: string,
    now: Date,
    expiresAt: Date,
    token?: string | null,
  ) => Promise<boolean>
  releaseOutboxLease: (id: string, owner: string, now: Date, token?: string | null) => Promise<void>
  markOutboxDone: (id: string, now: Date, options?: { readonly fence?: OutboxLease }) => Promise<boolean>
  markOutboxAttempt: (
    id: string,
    now: Date,
    options?: { readonly errorCode?: string; readonly fence?: OutboxLease },
  ) => Promise<boolean>
  requeueOutbox: (id: string, now?: Date) => Promise<boolean>
  disconnect: () => Promise<void>
}
type JmStoreModule = {
  connectJmStore: (url: string) => Promise<JmStore>
}

let h: WorkerOutboxHarness

before(async () => {
  h = await startWorkerOutboxHarness()
})

after(async () => {
  await h?.close()
})

function releaseFaults(holderId: string): string[] {
  return h.stub.holdEvents
    .filter((event) => event.action === 'release' && event.holderId === holderId)
    .map((event) => event.outcome)
}

async function startOutboxWorker() {
  return await h.startWorker({
    OPTISENSUS_WORKER_POLL_INTERVAL_MS: '20',
    OPTISENSUS_WORKER_OUTBOX_LIMIT: '10',
  })
}

async function waitJmAttempt(outboxId: string, attempts: number) {
  return await waitFor(
    async () => {
      const probe = await readJmOutboxRecovery(h.adminUrl, outboxId)
      return probe?.attempts === attempts ? probe : undefined
    },
    { label: `jm outbox attempts=${attempts}`, timeoutMs: 10_000, intervalMs: 20 },
  )
}

async function waitJmStatus(outboxId: string, status: string) {
  return await waitFor(
    async () => {
      const probe = await readJmOutboxRecovery(h.adminUrl, outboxId)
      return probe?.status === status ? probe : undefined
    },
    { label: `jm outbox status=${status}`, timeoutMs: 10_000, intervalMs: 20 },
  )
}

async function connectJmStore(): Promise<JmStore> {
  const mod = (await import(pathToFileURL(resolve(root, 'apps/api/dist/jm-store.js')).href)) as JmStoreModule
  return await mod.connectJmStore(h.space.runtimeEnv.OPTISENSUS_JM_DATABASE_URL!)
}

async function requeueJmOutbox(outboxId: string): Promise<void> {
  const store = await connectJmStore()
  try {
    assert.equal(await store.requeueOutbox(outboxId), true)
    const requeued = await readJmOutboxRecovery(h.adminUrl, outboxId)
    assert.equal(requeued?.status, 'pending')
    assert.equal(requeued?.attempts, 0)
    assert.equal(requeued?.lastErrorCode, null)
    assert.equal(requeued?.deadLetteredAt, null)
  } finally {
    await store.disconnect()
  }
}

async function seedJmTarget(outboxId: string, holderId: string, versionId: string) {
  await seedJmOutboxRecovery(h.adminUrl, {
    id: outboxId,
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    workbench: 'jm',
    maxAttempts: 3,
  })
}

async function assertDeadJm(outboxId: string, holderId: string, versionId: string): Promise<void> {
  h.stub.failNext('release', fault)
  const dead = await waitJmStatus(outboxId, 'dead')
  assert.equal(dead.attempts, 3)
  assert.equal(dead.lastErrorCode, 'PLATFORM_UNAVAILABLE')
  assert.ok(dead.deadLetteredAt)
  assert.equal(dead.nextAttemptAt, null)
  assert.equal(dead.leaseOwner, null)
  assert.equal(h.stub.isHeld(versionId, holderId), true)
  assert.deepEqual(releaseFaults(holderId), ['fault', 'fault', 'fault'])
}

async function assertJmReleased(outboxId: string, holderId: string, versionId: string): Promise<void> {
  const resumed = await startOutboxWorker()
  try {
    const done = await waitJmStatus(outboxId, 'done')
    assert.equal(done.attempts, 0)
    assert.ok(done.completedAt)
    assert.equal(done.leaseOwner, null)
    assert.equal(done.leaseToken, null)
    assert.equal(h.stub.isHeld(versionId, holderId), false)
    assert.deepEqual(releaseFaults(holderId), ['fault', 'fault', 'fault', 'released'])
  } finally {
    await h.stopWorker(resumed)
  }
}

async function assertExpiredJmLease(store: JmStore, outboxId: string, token: string): Promise<void> {
  const now = new Date()
  const expiresAt = new Date(Date.now() + leaseMs)
  assert.equal(await store.renewOutboxLease(outboxId, 'worker-old', now, expiresAt, token), false)
  assert.equal(await store.renewOutboxLease(outboxId, 'worker-old', now, expiresAt), false)
  assert.equal((await readJmOutboxRecovery(h.adminUrl, outboxId))?.leaseOwner, 'worker-old')
}

async function assertStaleJmWriter(
  store: JmStore,
  outboxId: string,
  oldToken: string,
  freshToken: string,
): Promise<void> {
  const now = new Date()
  const fence = { owner: 'worker-old', token: oldToken }
  await store.releaseOutboxLease(outboxId, 'worker-old', now, oldToken)
  const stillFresh = await readJmOutboxRecovery(h.adminUrl, outboxId)
  assert.equal(stillFresh?.leaseOwner, 'worker-new')
  assert.equal(stillFresh?.leaseToken, freshToken)
  assert.equal(
    await store.renewOutboxLease(outboxId, 'worker-old', now, new Date(Date.now() + 9000), oldToken),
    false,
  )
  assert.equal(await store.markOutboxDone(outboxId, now, { fence }), false)
  assert.equal(await store.markOutboxAttempt(outboxId, now, { errorCode: 'OLD_WORKER', fence }), false)
  const untouched = await readJmOutboxRecovery(h.adminUrl, outboxId)
  assert.equal(untouched?.status, 'pending')
  assert.equal(untouched?.attempts, 0)
  assert.equal(untouched?.leaseOwner, 'worker-new')
  assert.equal(untouched?.leaseToken, freshToken)
}

test('jm outbox 失败退避、死信保留 hold 且人工重排后恢复', async () => {
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-jm-dead'),
    contentType: 'audio/mpeg',
    fileName: 'jm-dead.mp3',
  })
  const holderId = 'jm-holder-dead-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-jm-dead-1'
  await seedJmTarget(outboxId, holderId, versionId)
  const worker = await startOutboxWorker()
  try {
    h.stub.failNext('release', fault)
    const first = await waitJmAttempt(outboxId, 1)
    assert.equal(first.status, 'pending')
    assert.equal(first.lastErrorCode, 'PLATFORM_UNAVAILABLE')
    assert.ok(first.nextAttemptAt)
    h.stub.failNext('release', fault)
    const second = await waitJmAttempt(outboxId, 2)
    assert.equal(second.status, 'pending')
    assert.equal(second.lastErrorCode, 'PLATFORM_UNAVAILABLE')
    await assertDeadJm(outboxId, holderId, versionId)
    await h.stopWorker(worker)
    await requeueJmOutbox(outboxId)
    await assertJmReleased(outboxId, holderId, versionId)
  } finally {
    await h.stopWorker(worker)
  }
})

test('JM outbox 租约 token 围栏：过期续期不复活，旧 token 不覆盖新租约结果', async () => {
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-jm-fence'),
    contentType: 'video/mp4',
    fileName: 'jm-fence.mp4',
  })
  const holderId = 'jm-holder-fence-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-jm-fence-1'
  await seedJmTarget(outboxId, holderId, versionId)
  const store = await connectJmStore()
  try {
    const old = await store.claimOutboxLease(
      outboxId,
      'worker-old',
      new Date(),
      new Date(Date.now() + leaseMs),
    )
    assert.ok(old)
    assert.ok(old.leaseToken)
    await setJmOutboxLeaseProbe(h.adminUrl, outboxId, {
      owner: 'worker-old',
      token: old.leaseToken,
      expiresAt: new Date(Date.now() - 1000),
    })
    await assertExpiredJmLease(store, outboxId, old.leaseToken)
    const fresh = await store.claimOutboxLease(
      outboxId,
      'worker-new',
      new Date(),
      new Date(Date.now() + leaseMs),
    )
    assert.ok(fresh)
    assert.ok(fresh.leaseToken)
    assert.notEqual(fresh.leaseToken, old.leaseToken)
    await assertStaleJmWriter(store, outboxId, old.leaseToken, fresh.leaseToken)
    const now = new Date()
    assert.equal(
      await store.markOutboxDone(outboxId, now, {
        fence: { owner: 'worker-new', token: fresh.leaseToken },
      }),
      true,
    )
    const done = await readJmOutboxRecovery(h.adminUrl, outboxId)
    assert.equal(done?.status, 'done')
    assert.equal(done?.leaseOwner, null)
    assert.equal(done?.leaseToken, null)
  } finally {
    await store.disconnect()
  }
})
