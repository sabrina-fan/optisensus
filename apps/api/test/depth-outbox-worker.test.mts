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
