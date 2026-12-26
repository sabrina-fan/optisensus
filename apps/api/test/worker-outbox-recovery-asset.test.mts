import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  readAssetOutboxRecovery,
  seedAssetOutboxRecovery,
  setAssetOutboxLeaseProbe,
} from '../../../infrastructure/database/support/worker-outbox-recovery-probe.mts'
import { startWorkerOutboxHarness, type WorkerOutboxHarness } from './support/worker-outbox-harness.mts'
import { waitFor } from './support/worker-process.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const sleep = (ms: number) => new Promise<void>((resolveDelay) => setTimeout(resolveDelay, ms))
const workspaceId = 'ws-worker-outbox-recovery'
const leaseMs = 5000

type OutboxLease = { readonly owner: string; readonly token: string | null }
type AssetStore = {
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
  releaseOutboxLease: (id: string, owner: string, token?: string | null) => Promise<void>
  markOutboxDone: (
    id: string,
    options?: { readonly now?: Date; readonly fence?: OutboxLease },
  ) => Promise<boolean>
  markOutboxAttempt: (
    id: string,
    options?: { readonly now?: Date; readonly errorCode?: string; readonly fence?: OutboxLease },
  ) => Promise<boolean>
  requeueOutbox: (id: string, now?: Date) => Promise<boolean>
  disconnect: () => Promise<void>
}
type AssetStoreModule = {
  connectAssetStore: (url: string) => Promise<AssetStore>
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

async function waitAssetAttempt(outboxId: string, attempts: number) {
  return await waitFor(
    async () => {
      const probe = await readAssetOutboxRecovery(h.adminUrl, outboxId)
      return probe?.attempts === attempts ? probe : undefined
    },
    { label: `asset outbox attempts=${attempts}`, timeoutMs: 10_000, intervalMs: 20 },
  )
}

async function waitAssetStatus(outboxId: string, status: string) {
  return await waitFor(
    async () => {
      const probe = await readAssetOutboxRecovery(h.adminUrl, outboxId)
      return probe?.status === status ? probe : undefined
    },
    { label: `asset outbox status=${status}`, timeoutMs: 10_000, intervalMs: 20 },
  )
}

async function connectAssetStore(): Promise<AssetStore> {
  const mod = (await import(
    pathToFileURL(resolve(root, 'apps/api/dist/asset-store.js')).href
  )) as AssetStoreModule
  return await mod.connectAssetStore(h.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
}

async function requeueAssetOutbox(outboxId: string): Promise<void> {
  const store = await connectAssetStore()
  try {
    assert.equal(await store.requeueOutbox(outboxId, new Date()), true)
    const requeued = await readAssetOutboxRecovery(h.adminUrl, outboxId)
    assert.equal(requeued?.status, 'pending')
    assert.equal(requeued?.attempts, 0)
    assert.equal(requeued?.lastErrorCode, null)
    assert.equal(requeued?.deadLetteredAt, null)
    assert.equal(requeued?.nextAttemptAt, null)
  } finally {
    await store.disconnect()
  }
}

async function seedAssetTarget(outboxId: string, holderId: string, versionId: string) {
  await seedAssetOutboxRecovery(h.adminUrl, {
    id: outboxId,
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    workbench: 'ic',
    maxAttempts: 3,
  })
}

async function assertDeadAsset(outboxId: string, holderId: string, versionId: string): Promise<void> {
  h.stub.failNext('release', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  const dead = await waitAssetStatus(outboxId, 'dead')
  assert.equal(dead.attempts, 3)
  assert.equal(dead.maxAttempts, 3)
  assert.equal(dead.lastErrorCode, 'PLATFORM_UNAVAILABLE')
  assert.ok(dead.deadLetteredAt)
  assert.equal(dead.nextAttemptAt, null)
  assert.equal(dead.leaseOwner, null)
  assert.equal(dead.leaseToken, null)
  assert.equal(dead.leaseExpiresAt, null)
  assert.equal(h.stub.isHeld(versionId, holderId), true)
  assert.deepEqual(releaseFaults(holderId), ['fault', 'fault', 'fault'])
  await sleep(700)
  const quiet = await readAssetOutboxRecovery(h.adminUrl, outboxId)
  assert.equal(quiet?.status, 'dead')
  assert.equal(quiet?.attempts, 3)
  assert.deepEqual(releaseFaults(holderId), ['fault', 'fault', 'fault'])
}

async function assertAssetReleased(outboxId: string, holderId: string, versionId: string): Promise<void> {
  const resumed = await startOutboxWorker()
  try {
    const done = await waitAssetStatus(outboxId, 'done')
    assert.equal(done.attempts, 0)
    assert.ok(done.completedAt)
    assert.equal(done.lastErrorCode, null)
    assert.equal(done.leaseOwner, null)
    assert.equal(done.leaseToken, null)
    assert.equal(h.stub.isHeld(versionId, holderId), false)
    assert.deepEqual(releaseFaults(holderId), ['fault', 'fault', 'fault', 'released'])
  } finally {
    await h.stopWorker(resumed)
  }
}

test('asset outbox 失败退避、重试上限进入死信并保留 hold，人工重排后恢复释放', async () => {
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-asset-dead'),
    contentType: 'image/png',
    fileName: 'asset-dead.png',
  })
  const holderId = 'holder-asset-dead-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-asset-dead-1'
  await seedAssetTarget(outboxId, holderId, versionId)
  const worker = await startOutboxWorker()
  try {
    h.stub.failNext('release', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
    const first = await waitAssetAttempt(outboxId, 1)
    assert.equal(first.status, 'pending')
    assert.equal(first.lastErrorCode, 'PLATFORM_UNAVAILABLE')
    assert.equal(first.deadLetteredAt, null)
    assert.equal(first.leaseOwner, null)
    assert.equal(first.leaseToken, null)
    assert.ok(first.nextAttemptAt)
    assert.ok(Date.parse(first.nextAttemptAt) > Date.now() - 1000)
    assert.equal(h.stub.isHeld(versionId, holderId), true)
    await sleep(180)
    assert.equal((await readAssetOutboxRecovery(h.adminUrl, outboxId))?.attempts, 1)

    h.stub.failNext('release', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
    const second = await waitAssetAttempt(outboxId, 2)
    assert.equal(second.status, 'pending')
    assert.equal(second.lastErrorCode, 'PLATFORM_UNAVAILABLE')
    assert.ok(second.nextAttemptAt)
    assert.equal(h.stub.isHeld(versionId, holderId), true)

    await assertDeadAsset(outboxId, holderId, versionId)
    await h.stopWorker(worker)
    await requeueAssetOutbox(outboxId)
    await assertAssetReleased(outboxId, holderId, versionId)
  } finally {
    await h.stopWorker(worker)
  }
})

async function assertExpiredAssetLease(store: AssetStore, outboxId: string, token: string): Promise<void> {
  const now = new Date()
  const expiresAt = new Date(Date.now() + leaseMs)
  assert.equal(await store.renewOutboxLease(outboxId, 'worker-old', now, expiresAt, token), false)
  assert.equal(await store.renewOutboxLease(outboxId, 'worker-old', now, expiresAt), false)
  assert.equal((await readAssetOutboxRecovery(h.adminUrl, outboxId))?.leaseOwner, 'worker-old')
}

async function assertStaleAssetWriter(
  store: AssetStore,
  outboxId: string,
  oldToken: string,
  freshToken: string,
): Promise<void> {
  const now = new Date()
  const fence = { owner: 'worker-old', token: oldToken }
  await store.releaseOutboxLease(outboxId, 'worker-old', oldToken)
  const stillFresh = await readAssetOutboxRecovery(h.adminUrl, outboxId)
  assert.equal(stillFresh?.leaseOwner, 'worker-new')
  assert.equal(stillFresh?.leaseToken, freshToken)
  assert.equal(
    await store.renewOutboxLease(outboxId, 'worker-old', now, new Date(Date.now() + 9000), oldToken),
    false,
  )
  assert.equal(await store.markOutboxDone(outboxId, { fence }), false)
  assert.equal(await store.markOutboxAttempt(outboxId, { errorCode: 'OLD_WORKER', fence }), false)
  const untouched = await readAssetOutboxRecovery(h.adminUrl, outboxId)
  assert.equal(untouched?.status, 'pending')
  assert.equal(untouched?.attempts, 0)
  assert.equal(untouched?.leaseOwner, 'worker-new')
  assert.equal(untouched?.leaseToken, freshToken)
}

test('asset outbox 租约 token 围栏：过期续期不复活，旧 token 不覆盖新租约结果', async () => {
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-asset-fence'),
    contentType: 'image/png',
    fileName: 'asset-fence.png',
  })
  const holderId = 'holder-asset-fence-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-asset-fence-1'
  await seedAssetTarget(outboxId, holderId, versionId)
  const store = await connectAssetStore()
  try {
    const old = await store.claimOutboxLease(
      outboxId,
      'worker-old',
      new Date(),
      new Date(Date.now() + leaseMs),
    )
    assert.ok(old)
    assert.ok(old.leaseToken)
    await setAssetOutboxLeaseProbe(h.adminUrl, outboxId, {
      owner: 'worker-old',
      token: old.leaseToken,
      expiresAt: new Date(Date.now() - 1000),
    })
    await assertExpiredAssetLease(store, outboxId, old.leaseToken)
    const fresh = await store.claimOutboxLease(
      outboxId,
      'worker-new',
      new Date(),
      new Date(Date.now() + leaseMs),
    )
    assert.ok(fresh)
    assert.ok(fresh.leaseToken)
    assert.notEqual(fresh.leaseToken, old.leaseToken)
    await assertStaleAssetWriter(store, outboxId, old.leaseToken, fresh.leaseToken)
    assert.equal(
      await store.markOutboxDone(outboxId, {
        fence: { owner: 'worker-new', token: fresh.leaseToken },
      }),
      true,
    )
    const done = await readAssetOutboxRecovery(h.adminUrl, outboxId)
    assert.equal(done?.status, 'done')
    assert.equal(done?.leaseOwner, null)
    assert.equal(done?.leaseToken, null)
    assert.ok(done?.completedAt)
  } finally {
    await store.disconnect()
  }
})
