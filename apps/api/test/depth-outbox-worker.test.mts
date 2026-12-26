import { connectGeneratedClient } from '@optisensus/database'
import type * as DepthOutbox from '../src/depth-store-outbox.ts'
import type * as DepthModule from '../src/depth-store.ts'
import { afterQuery } from './support/worker-outbox-recovery-checks.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readDepthOutbox, seedDepthOutbox } from '../../../infrastructure/database/support/worker-probe.mts'
import { startWorkerOutboxHarness, type WorkerOutboxHarness } from './support/worker-outbox-harness.mts'
import { waitFor } from './support/worker-process.mts'

let h: WorkerOutboxHarness

before(async () => {
  h = await startWorkerOutboxHarness()
})

after(async () => {
  await h?.close()
})

const workspaceId = 'ws-worker-outbox'

test('Worker 自动处理 depth_hold_outbox 的待处理释放', async () => {
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-depth-release'),
    contentType: 'video/x-msvideo',
    fileName: 'depth-release.avi',
    retentionClass: 'result',
  })
  const holderId = 'depth-holder-release-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-depth-release-1'
  await seedDepthOutbox(h.adminUrl, {
    id: outboxId,
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    operation: 'release',
  })

  const worker = await h.startWorker()
  try {
    const row = await waitFor(
      async () => {
        const probe = await readDepthOutbox(h.adminUrl, outboxId)
        return probe?.status === 'done' ? probe : undefined
      },
      { label: 'depth outbox 完成', timeoutMs: 15_000 },
    )
    assert.equal(row.attempts, 0)
    assert.ok(row.completedAt)
    assert.equal(row.leaseOwner, null)
    assert.equal(row.leaseExpiresAt, null)
    assert.equal(h.stub.isHeld(versionId, holderId), false)
    assert.equal(
      h.stub.holdEvents.filter((event) => event.action === 'release' && event.holderId === holderId).length,
      1,
    )
  } finally {
    await h.stopWorker(worker)
  }
})

test('Depth Outbox 释放失败后自动重试成功，且未过期租约不被抢占', async () => {
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-depth-retry'),
    contentType: 'video/x-msvideo',
    fileName: 'depth-retry.avi',
    retentionClass: 'result',
  })
  const holderId = 'depth-holder-retry-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-depth-retry-1'
  await seedDepthOutbox(h.adminUrl, {
    id: outboxId,
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    operation: 'release',
  })
  h.stub.failNext('release', { status: 503 })

  const worker = await h.startWorker({ OPTISENSUS_WORKER_POLL_INTERVAL_MS: '300' })
  try {
    const row = await waitFor(
      async () => {
        const probe = await readDepthOutbox(h.adminUrl, outboxId)
        return probe?.status === 'done' ? probe : undefined
      },
      { label: 'depth outbox 重试成功', timeoutMs: 15_000 },
    )
    assert.ok(row.attempts >= 1)
    assert.ok(row.completedAt)
    assert.equal(row.leaseOwner, null)
    assert.equal(row.leaseExpiresAt, null)
    assert.equal(h.stub.isHeld(versionId, holderId), false)
    const outcomes = h.stub.holdEvents
      .filter((event) => event.action === 'release' && event.holderId === holderId)
      .map((event) => event.outcome)
    assert.deepEqual(outcomes, ['fault', 'released'])
  } finally {
    await h.stopWorker(worker)
  }
})

async function depthStore() {
  const mod = (await import(new URL('../dist/depth-store.js', import.meta.url).href)) as typeof DepthModule
  return mod.connectDepthStore(h.space.runtimeEnv.OPTISENSUS_CANVAS_DATABASE_URL!)
}

async function seedLease(id: string) {
  await seedDepthOutbox(h.adminUrl, {
    id,
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    platformVersionId: 'depth-version',
    holderId: id,
  })
}

test('IC-016 同名重领时过期凭证不能续租或覆盖新租约', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const store = await depthStore()
  const id = 'depth-reentry'
  await seedLease(id)
  try {
    const start = new Date()
    const expiry = new Date(start.getTime() + 300)
    const first = await store.claimOutboxLease(id, 'worker', start, expiry)
    assert.ok(first?.leaseOwner)
    t.mock.timers.setTime(expiry.getTime())
    const future = new Date(Date.now() + 60000)
    assert.equal(await store.renewOutboxLease(id, first.leaseOwner, start, future), false)
    assert.equal(await store.releaseOutboxLease(id, first.leaseOwner, start), false)
    assert.equal(await store.markOutboxAttempt(id, start, first.leaseOwner), false)
    assert.equal(await store.markOutboxDone(id, start, first.leaseOwner), false)
    const next = await store.claimOutboxLease(id, 'worker', new Date(), future)
    assert.ok(next?.leaseOwner)
    assert.notEqual(next.leaseOwner, first.leaseOwner)
    assert.equal(await store.renewOutboxLease(id, first.leaseOwner, start, future), false)
    await store.releaseOutboxLease(id, first.leaseOwner, start)
    await store.markOutboxAttempt(id, start, first.leaseOwner)
    await store.markOutboxDone(id, start, first.leaseOwner)
    const row = await readDepthOutbox(h.adminUrl, id)
    assert.equal(row?.status, 'pending')
    assert.equal(row?.attempts, 0)
    assert.equal(row?.leaseOwner, next.leaseOwner)
    assert.equal(await store.renewOutboxLease(id, next.leaseOwner, new Date(), future), true)
    await store.markOutboxDone(id, new Date(), next.leaseOwner)
    assert.equal((await readDepthOutbox(h.adminUrl, id))?.status, 'done')
  } finally {
    await store.disconnect()
  }
})

test('IC-016 同一次认领的旧心跳迟到，不能缩短已续租的期限', async () => {
  const store = await depthStore()
  const id = 'depth-delayed-heartbeat'
  await seedLease(id)
  try {
    const start = new Date()
    const newer = new Date(start.getTime() + 60000)
    const earlier = new Date(start.getTime() + 30000)
    const claimed = await store.claimOutboxLease(id, 'worker', start, earlier)
    assert.ok(claimed?.leaseOwner)
    assert.equal(await store.renewOutboxLease(id, claimed.leaseOwner, start, newer), true)
    await store.renewOutboxLease(id, claimed.leaseOwner, start, earlier)
    const row = await readDepthOutbox(h.adminUrl, id)
    assert.equal(row?.leaseExpiresAt, newer.toISOString())
    assert.equal(await store.markOutboxDone(id, start, claimed.leaseOwner), true)
  } finally {
    await store.disconnect()
  }
})

async function setupDelayedClaim(id: string) {
  await seedLease(id)
  const mod = (await import(
    new URL('../dist/depth-store-outbox.js', import.meta.url).href
  )) as typeof DepthOutbox
  const client = await connectGeneratedClient('business', h.space.runtimeEnv.OPTISENSUS_CANVAS_DATABASE_URL!)
  return { mod, client }
}

test('IC-016 认领写入后回读前同名重领，首个调用拿不到后继凭证', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const id = 'depth-readback'
  const { mod, client } = await setupDelayedClaim(id)
  try {
    const winner = mod.depthOutboxOperations(client)
    const expiry = new Date(Date.now() + 500)
    let proof: string | undefined
    const delayed = afterQuery(client, 'updateMany', async () => {
      t.mock.timers.setTime(expiry.getTime())
      const next = await winner.claimOutboxLease(id, 'worker', new Date(), new Date(Date.now() + 60000))
      assert.ok(next?.leaseOwner)
      proof = next.leaseOwner
    })
    const first = mod.depthOutboxOperations(delayed)
    assert.equal(await first.claimOutboxLease(id, 'worker', new Date(), expiry), null)
    assert.ok(proof)
    assert.equal(await winner.markOutboxDone(id, new Date(), proof), true)
  } finally {
    await client.$disconnect()
  }
})

test('IC-016 旧时间戳发起完成，写入等待跨过租期必须回滚', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const id = 'depth-write-expiry'
  const { mod, client } = await setupDelayedClaim(id)
  try {
    const store = mod.depthOutboxOperations(client)
    const now = new Date()
    const expiry = new Date(now.getTime() + 500)
    const first = await store.claimOutboxLease(id, 'worker', now, expiry)
    assert.ok(first?.leaseOwner)
    const delayed = afterQuery(client, 'updateMany', () => t.mock.timers.setTime(expiry.getTime()))
    assert.equal(await mod.depthOutboxOperations(delayed).markOutboxDone(id, now, first.leaseOwner), false)
    const row = await readDepthOutbox(h.adminUrl, id)
    assert.equal(row?.status, 'pending')
    assert.equal(row?.leaseOwner, first.leaseOwner)
    const next = await store.claimOutboxLease(id, 'worker', new Date(), new Date(Date.now() + 60000))
    assert.ok(next?.leaseOwner)
    assert.equal(await store.markOutboxDone(id, new Date(), next.leaseOwner), true)
  } finally {
    await client.$disconnect()
  }
})
