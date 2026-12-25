import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  readAssetOutbox,
  readJmOutbox,
  seedAssetOutbox,
  seedJmOutbox,
  setAssetOutboxLease,
  setJmOutboxLease,
} from '../../../infrastructure/database/support/worker-probe.mts'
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
const workbench = 'ic'

test('Worker 自动处理 asset_hold_outbox 的释放补偿并标记完成', async () => {
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-release'),
    contentType: 'image/png',
    fileName: 'release.png',
  })
  const holderId = 'holder-release-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  assert.equal(h.stub.isHeld(versionId, holderId), true)
  const outboxId = 'outbox-asset-release-1'
  await seedAssetOutbox(h.adminUrl, {
    id: outboxId,
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    operation: 'release',
    workbench,
  })

  const worker = await h.startWorker()
  try {
    const row = await waitFor(
      async () => {
        const probe = await readAssetOutbox(h.adminUrl, outboxId)
        return probe?.status === 'done' ? probe : undefined
      },
      { label: 'asset outbox 完成', timeoutMs: 15_000 },
    )
    assert.equal(row.attempts, 0)
    assert.ok(row.completedAt)
    assert.equal(row.leaseOwner, null)
    assert.equal(row.leaseExpiresAt, null)
    assert.equal(h.stub.isHeld(versionId, holderId), false)
    assert.equal(
      h.stub.holdEvents.some(
        (event) =>
          event.action === 'release' &&
          event.versionId === versionId &&
          event.holderId === holderId &&
          event.outcome === 'released',
      ),
      true,
    )
  } finally {
    await h.stopWorker(worker)
  }
})

test('Worker 自动处理 jm_hold_outbox 的待处理释放', async () => {
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-jm-release'),
    contentType: 'audio/mpeg',
    fileName: 'jm-release.mp3',
  })
  const holderId = 'jm-holder-release-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-jm-release-1'
  await seedJmOutbox(h.adminUrl, {
    id: outboxId,
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    workbench: 'jm',
  })

  const worker = await h.startWorker()
  try {
    const row = await waitFor(
      async () => {
        const probe = await readJmOutbox(h.adminUrl, outboxId)
        return probe?.status === 'done' ? probe : undefined
      },
      { label: 'jm outbox 完成', timeoutMs: 15_000 },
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

test('Outbox 释放失败时保留待处理并累计尝试次数，下一轮自动重试成功', async () => {
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-retry'),
    contentType: 'image/png',
    fileName: 'retry.png',
  })
  const holderId = 'holder-retry-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-asset-retry-1'
  await seedAssetOutbox(h.adminUrl, {
    id: outboxId,
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    operation: 'release',
    workbench,
  })
  h.stub.failNext('release', { status: 503 })

  const worker = await h.startWorker({ OPTISENSUS_WORKER_POLL_INTERVAL_MS: '300' })
  try {
    const failed = await waitFor(
      async () => {
        const probe = await readAssetOutbox(h.adminUrl, outboxId)
        return probe !== null && probe.status === 'pending' && probe.attempts >= 1 ? probe : undefined
      },
      { label: 'outbox 记录失败尝试', timeoutMs: 15_000 },
    )
    assert.equal(failed.leaseOwner, null)
    assert.equal(failed.leaseExpiresAt, null)

    const row = await waitFor(
      async () => {
        const probe = await readAssetOutbox(h.adminUrl, outboxId)
        return probe?.status === 'done' ? probe : undefined
      },
      { label: 'outbox 重试成功', timeoutMs: 15_000 },
    )
    assert.ok(row.attempts >= 1)
    assert.ok(row.completedAt)
    assert.equal(h.stub.isHeld(versionId, holderId), false)
    const outcomes = h.stub.holdEvents
      .filter((event) => event.action === 'release' && event.holderId === holderId)
      .map((event) => event.outcome)
    assert.deepEqual(outcomes, ['fault', 'released'])
  } finally {
    await h.stopWorker(worker)
  }
})

test('JM Outbox 释放失败后自动重试成功', async () => {
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-jm-retry'),
    contentType: 'video/mp4',
    fileName: 'jm-retry.mp4',
  })
  const holderId = 'jm-holder-retry-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-jm-retry-1'
  await seedJmOutbox(h.adminUrl, {
    id: outboxId,
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    workbench: 'jm',
  })
  h.stub.failNext('release', { status: 503 })

  const worker = await h.startWorker()
  try {
    const row = await waitFor(
      async () => {
        const probe = await readJmOutbox(h.adminUrl, outboxId)
        return probe?.status === 'done' ? probe : undefined
      },
      { label: 'jm outbox 重试成功', timeoutMs: 15_000 },
    )
    assert.ok(row.attempts >= 1)
    assert.ok(row.completedAt)
    assert.equal(h.stub.isHeld(versionId, holderId), false)
  } finally {
    await h.stopWorker(worker)
  }
})

test('未过期的 Outbox 租约不被抢占，过期后可接管', async () => {
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-lease'),
    contentType: 'image/png',
    fileName: 'lease.png',
  })
  const holderId = 'holder-lease-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-asset-lease-1'
  await seedAssetOutbox(h.adminUrl, {
    id: outboxId,
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    operation: 'release',
    workbench,
  })
  await setAssetOutboxLease(h.adminUrl, outboxId, {
    owner: 'other-worker',
    expiresAt: new Date(Date.now() + 2500),
  })

  const worker = await h.startWorker()
  try {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 400))
    const held = await readAssetOutbox(h.adminUrl, outboxId)
    assert.equal(held?.status, 'pending')
    assert.equal(held?.attempts, 0)
    assert.equal(held?.leaseOwner, 'other-worker')
    assert.equal(h.stub.isHeld(versionId, holderId), true)

    await setAssetOutboxLease(h.adminUrl, outboxId, {
      owner: 'other-worker',
      expiresAt: new Date(Date.now() - 1000),
    })
    const row = await waitFor(
      async () => {
        const probe = await readAssetOutbox(h.adminUrl, outboxId)
        return probe?.status === 'done' ? probe : undefined
      },
      { label: '过期租约被接管', timeoutMs: 15_000 },
    )
    assert.equal(row.completedAt !== null, true)
    assert.equal(h.stub.isHeld(versionId, holderId), false)
  } finally {
    await h.stopWorker(worker)
  }
})

test('JM Outbox 未过期租约不被抢占，过期后可接管', async () => {
  const versionId = h.stub.seedUnregisteredVersion({
    ownerNamespace: h.ownerNamespace,
    bytes: Buffer.from('synthetic-jm-lease'),
    contentType: 'image/png',
    fileName: 'jm-lease.png',
  })
  const holderId = 'jm-holder-lease-1'
  assert.equal(h.stub.seedHold(versionId, holderId), true)
  const outboxId = 'outbox-jm-lease-1'
  await seedJmOutbox(h.adminUrl, {
    id: outboxId,
    workspaceId,
    ownerNamespace: h.ownerNamespace,
    platformVersionId: versionId,
    holderId,
    workbench: 'jm',
  })
  await setJmOutboxLease(h.adminUrl, outboxId, {
    owner: 'other-worker',
    expiresAt: new Date(Date.now() + 2500),
  })

  const worker = await h.startWorker()
  try {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 400))
    const held = await readJmOutbox(h.adminUrl, outboxId)
    assert.equal(held?.status, 'pending')
    assert.equal(held?.attempts, 0)
    assert.equal(held?.leaseOwner, 'other-worker')

    await setJmOutboxLease(h.adminUrl, outboxId, {
      owner: 'other-worker',
      expiresAt: new Date(Date.now() - 1000),
    })
    const row = await waitFor(
      async () => {
        const probe = await readJmOutbox(h.adminUrl, outboxId)
        return probe?.status === 'done' ? probe : undefined
      },
      { label: 'JM 过期租约被接管', timeoutMs: 15_000 },
    )
    assert.equal(row.completedAt !== null, true)
    assert.equal(h.stub.isHeld(versionId, holderId), false)
  } finally {
    await h.stopWorker(worker)
  }
})

test('两个 Worker 并发处理 Outbox 不重复释放', async () => {
  const count = 6
  const holders: string[] = []
  const ids: string[] = []
  for (let index = 0; index < count; index += 1) {
    const versionId = h.stub.seedUnregisteredVersion({
      ownerNamespace: h.ownerNamespace,
      bytes: Buffer.from(`synthetic-concurrent-${index}`),
      contentType: 'image/png',
      fileName: `concurrent-${index}.png`,
    })
    const holderId = `holder-concurrent-${index}`
    holders.push(holderId)
    assert.equal(h.stub.seedHold(versionId, holderId), true)
    const outboxId = `outbox-asset-concurrent-${index}`
    ids.push(outboxId)
    await seedAssetOutbox(h.adminUrl, {
      id: outboxId,
      workspaceId,
      ownerNamespace: h.ownerNamespace,
      platformVersionId: versionId,
      holderId,
      operation: 'release',
      workbench,
    })
  }

  const [workerA, workerB] = await Promise.all([
    h.startWorker({ OPTISENSUS_WORKER_POLL_INTERVAL_MS: '10' }),
    h.startWorker({ OPTISENSUS_WORKER_POLL_INTERVAL_MS: '10' }),
  ])
  try {
    await waitFor(
      async () => {
        const rows = await Promise.all(ids.map((id) => readAssetOutbox(h.adminUrl, id)))
        return rows.every((row) => row?.status === 'done')
      },
      { label: '并发 Worker 完成全部 Outbox', timeoutMs: 20_000 },
    )
    for (const holderId of holders) {
      const releases = h.stub.holdEvents.filter(
        (event) => event.action === 'release' && event.holderId === holderId,
      )
      assert.equal(releases.length, 1, `holder ${holderId} 应只释放一次`)
    }
  } finally {
    await Promise.all([h.stopWorker(workerA), h.stopWorker(workerB)])
  }
})
