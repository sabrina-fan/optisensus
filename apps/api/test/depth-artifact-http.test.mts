import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, before, test } from 'node:test'
import {
  jobOf,
  replayedOf,
  startDepthHttpFixture,
  type DepthHttpFixture,
} from './support/depth-http-fixture.mts'
import {
  assertApiError,
  assertArtifactVersionHeld,
  assertCanvasUntouched,
  assertCreatedArtifact,
  assertDownloadGrants,
  assertDownloadHeaders,
  assertNoActiveHold,
  assertSettlementOutbox,
  artifactsOf,
  canvasSnapshot,
  jobRow,
  newOutboxSince,
  outboxRows,
  seedConflictArtifact,
  withTimeout,
} from './support/depth-artifact-asserts.mts'
import {
  deleteDepthArtifactForTest,
  depthJobByIdempotency,
} from '../../../infrastructure/database/support/depth-artifact-probe.mts'

process.env.OPTISENSUS_DEPTH_JOB_TIMEOUT_MS = '1200'

let fx: DepthHttpFixture

before(async () => {
  fx = await startDepthHttpFixture()
})

after(async () => {
  await fx?.close()
})

test('成功结算只保存平台元数据并登记持有，下载通过短时授权', async () => {
  const canvas = await fx.createCanvas('B3 成功结算')
  const body = fx.canvasJob(canvas, { frameCount: 6, frameIntervalMs: 100 })
  const job = jobOf(await fx.submit(fx.projectA.id, body), 202)
  assert.equal(job.status, 'succeeded')
  assert.ok(job.result)

  const artifacts = await artifactsOf(fx, job.id)
  assert.equal(artifacts.length, 1)
  const artifact = artifacts[0]!
  assertCreatedArtifact(fx, job, artifact)
  assertArtifactVersionHeld(fx, artifact)

  const outboxes = (await outboxRows(fx)).filter((row) => row.holderId === artifact.holderId)
  assert.equal(outboxes.length, 1)
  assertSettlementOutbox(fx, artifact, outboxes[0]!)

  const grantsBefore = fx.platform.readGrants.length
  const download = await fx.downloadVideo(fx.projectA.id, job.id)
  assert.equal(download.status, 200, download.text)
  assertDownloadHeaders(download.headers, job, artifact, { numerator: 1, denominator: 10 })
  assert.equal(createHash('sha256').update(download.bytes).digest('hex'), artifact.sha256)
  assert.equal(download.bytes.length, artifact.bytes)
  assert.equal(download.bytes.subarray(0, 4).toString('ascii'), 'RIFF')
  assertDownloadGrants(fx, grantsBefore, artifact)
})

test('上传失败不提交任务、不写入元数据也不留下持有或补偿记录', async () => {
  const canvas = await fx.createCanvas('B3 上传失败')
  const outboxBefore = new Set((await outboxRows(fx)).map((row) => row.id))
  const holdsBefore = fx.platform.holdEvents.length
  const readGrantsBefore = fx.platform.readGrants.length
  fx.platform.failNext('upload', {
    status: 503,
    code: 'PLATFORM_UNAVAILABLE',
    message: '中台服务暂时不可用',
  })
  const body = fx.canvasJob(canvas, { frameCount: 3 })
  const response = await fx.submit(fx.projectA.id, body)
  assertApiError(response, 503, 'PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试')

  const row = await depthJobByIdempotency(fx.canvasDb, {
    workspaceId: fx.sc.group.workspaceId,
    ownerNamespace: fx.ns,
    projectId: fx.projectA.id,
    idempotencyKey: body.idempotencyKey as string,
  })
  assert.ok(row)
  assert.equal(row.status, 'pending')
  assert.equal(row.resultJson, null)
  assert.equal(row.writebackJson, null)
  assert.equal(row.completedAt, null)
  assert.equal((await artifactsOf(fx, String(row.id))).length, 0)
  assert.equal((await newOutboxSince(fx, outboxBefore)).length, 0)
  assert.equal(fx.platform.holdEvents.length, holdsBefore)
  assert.equal(fx.platform.readGrants.length, readGrantsBefore)
  assertCanvasUntouched(await canvasSnapshot(fx, canvas.id))
})

test('持有失败回滚上传并完成补偿记录，不写入产物元数据', async () => {
  const canvas = await fx.createCanvas('B3 持有失败')
  const outboxBefore = new Set((await outboxRows(fx)).map((row) => row.id))
  const holdsBefore = fx.platform.holdEvents.length
  fx.platform.failNext('hold', {
    status: 503,
    code: 'PLATFORM_UNAVAILABLE',
    message: '中台服务暂时不可用',
  })
  const body = fx.canvasJob(canvas, { frameCount: 3 })
  const response = await fx.submit(fx.projectA.id, body)
  assertApiError(response, 503, 'PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试')

  const row = await depthJobByIdempotency(fx.canvasDb, {
    workspaceId: fx.sc.group.workspaceId,
    ownerNamespace: fx.ns,
    projectId: fx.projectA.id,
    idempotencyKey: body.idempotencyKey as string,
  })
  assert.ok(row)
  assert.equal(row.status, 'pending')
  assert.equal((await artifactsOf(fx, String(row.id))).length, 0)

  const added = await newOutboxSince(fx, outboxBefore)
  assert.equal(added.length, 1)
  const outbox = added[0]!
  assert.equal(outbox.status, 'done')
  assert.equal(outbox.attempts, 0)
  assert.equal(outbox.leaseOwner, null)
  assert.equal(outbox.leaseExpiresAt, null)
  assert.ok(outbox.completedAt instanceof Date)
  assert.equal(outbox.workbench, 'ic')
  assert.equal(outbox.operation, 'release')
  const version = fx.platform.version(outbox.platformVersionId)
  assert.ok(version)
  assert.equal(version.status, 'ready')
  assert.deepEqual(version.activeHolds, [])
  assert.equal(fx.platform.isHeld(outbox.platformVersionId, outbox.holderId), false)
  const events = fx.platform.holdEvents.slice(holdsBefore)
  assert.ok(events.some((event) => event.action === 'acquire' && event.outcome === 'fault'))
  assert.ok(
    events.some(
      (event) =>
        event.action === 'release' && event.holderId === outbox.holderId && event.outcome === 'released',
    ),
  )
  assertCanvasUntouched(await canvasSnapshot(fx, canvas.id))
})

async function assertTransactionFailureCompensated(
  pendingId: string,
  canvasId: string,
  conflictId: string,
  outboxBefore: ReadonlySet<string>,
  holdsBefore: number,
): Promise<void> {
  const stillPending = await jobRow(fx, pendingId)
  assert.equal(stillPending.status, 'pending')
  assert.equal(stillPending.resultJson, null)
  assert.equal(stillPending.writebackJson, null)
  const afterFailure = await artifactsOf(fx, pendingId)
  assert.deepEqual(
    afterFailure.map((row) => row.id),
    [conflictId],
  )
  assert.equal((await canvasSnapshot(fx, canvasId)).version, 1)
  const added = await newOutboxSince(fx, outboxBefore)
  assert.equal(added.length, 1)
  const outbox = added[0]!
  assert.equal(outbox.status, 'done')
  assert.equal(outbox.attempts, 0)
  assert.equal(outbox.leaseOwner, null)
  const failureEvents = fx.platform.holdEvents.slice(holdsBefore)
  const acquired = failureEvents.filter((event) => event.action === 'acquire' && event.outcome === 'active')
  const released = failureEvents.filter((event) => event.action === 'release' && event.outcome === 'released')
  assert.equal(acquired.length, 1)
  assert.equal(released.length, 1)
  assert.equal(acquired[0]?.holderId, outbox.holderId)
  assert.equal(released[0]?.holderId, outbox.holderId)
  assert.equal(fx.platform.isHeld(outbox.platformVersionId, outbox.holderId), false)
  assert.deepEqual(fx.platform.version(outbox.platformVersionId)?.activeHolds, [])
}

test('数据库事务失败释放持有且无残留，修复后重试成功', async () => {
  const canvas = await fx.createCanvas('B3 事务失败')
  const pending = jobOf(
    await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { profileKey: 'depth-async', frameCount: 3 })),
    202,
  )
  assert.equal(pending.status, 'pending')
  const conflictId = 'artifact_conflict_b3'
  await seedConflictArtifact(fx, pending.id, conflictId)
  const outboxBefore = new Set((await outboxRows(fx)).map((row) => row.id))
  const holdsBefore = fx.platform.holdEvents.length
  const failed = await fx.reconcile(fx.projectA.id, pending.id)
  assertApiError(failed, 500, 'INTERNAL_ERROR', '服务暂时无法处理请求')
  await assertTransactionFailureCompensated(pending.id, canvas.id, conflictId, outboxBefore, holdsBefore)
  await deleteDepthArtifactForTest(fx.canvasDb, conflictId)

  const retry = jobOf(await fx.reconcile(fx.projectA.id, pending.id), 200)
  assert.equal(retry.status, 'succeeded')
  const artifacts = await artifactsOf(fx, pending.id)
  assert.equal(artifacts.length, 1)
  const artifact = artifacts[0]!
  assert.equal(fx.platform.isHeld(artifact.platformVersionId, artifact.holderId), true)
  assert.equal(fx.platform.version(artifact.platformVersionId)?.activeHolds.includes(artifact.holderId), true)
  assert.equal((await canvasSnapshot(fx, canvas.id)).version, 2)
  const retryOutbox = (await outboxRows(fx)).find((row) => row.holderId === artifact.holderId)
  assert.equal(retryOutbox?.status, 'done')
})

test('重复结算与重放幂等，不重复上传或登记', async () => {
  const canvas = await fx.createCanvas('B3 幂等')
  const body = fx.canvasJob(canvas, { frameCount: 3 })
  const job = jobOf(await fx.submit(fx.projectA.id, body), 202)
  assert.equal(job.status, 'succeeded')
  const artifactsBefore = await artifactsOf(fx, job.id)
  assert.equal(artifactsBefore.length, 1)
  const requestsBefore = fx.platform.requests.length
  const holdsBefore = fx.platform.holdEvents.length
  const operationsBefore = fx.harness.simulator.operations.length

  const first = jobOf(await fx.reconcile(fx.projectA.id, job.id), 200)
  const second = jobOf(await fx.reconcile(fx.projectA.id, job.id), 200)
  assert.equal(first.status, 'succeeded')
  assert.equal(second.status, 'succeeded')
  assert.deepEqual(second.result, job.result)
  const replay = await fx.submit(fx.projectA.id, body)
  assert.equal(replay.status, 200, replay.text)
  assert.equal(replayedOf(replay, 200), true)
  assert.equal(jobOf(replay, 200).id, job.id)
  assert.equal((await artifactsOf(fx, job.id)).length, 1)
  assert.equal(fx.platform.requests.length, requestsBefore)
  assert.equal(fx.platform.holdEvents.length, holdsBefore)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
})

test('并发结算只登记一个产物，失败方释放自己的持有', async () => {
  const canvas = await fx.createCanvas('B3 并发结算')
  const pending = jobOf(
    await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { profileKey: 'depth-async', frameCount: 3 })),
    202,
  )
  const outboxBefore = new Set((await outboxRows(fx)).map((row) => row.id))
  const holdsBefore = fx.platform.holdEvents.length
  const responses = await Promise.all([
    fx.reconcile(fx.projectA.id, pending.id),
    fx.reconcile(fx.projectA.id, pending.id),
    fx.reconcile(fx.projectA.id, pending.id),
  ])
  for (const response of responses) {
    const job = jobOf(response, 200)
    assert.equal(job.status, 'succeeded')
  }
  const job = jobOf(await fx.getJob(fx.projectA.id, pending.id), 200)
  assert.equal(job.status, 'succeeded')
  const artifacts = await artifactsOf(fx, pending.id)
  assert.equal(artifacts.length, 1)
  const artifact = artifacts[0]!
  assert.equal(fx.platform.isHeld(artifact.platformVersionId, artifact.holderId), true)
  assert.equal((await canvasSnapshot(fx, canvas.id)).version, 2)

  const addedOutbox = await newOutboxSince(fx, outboxBefore)
  assert.ok(addedOutbox.length >= 1)
  for (const outbox of addedOutbox) {
    assert.equal(outbox.status, 'done')
    assert.equal(outbox.attempts, 0)
    assert.equal(outbox.leaseOwner, null)
  }
  const events = fx.platform.holdEvents.slice(holdsBefore)
  const acquired = events.filter((event) => event.action === 'acquire' && event.outcome === 'active')
  assert.ok(acquired.length >= 1)
  for (const event of acquired) {
    assert.equal(fx.platform.isHeld(event.versionId, event.holderId), event.holderId === artifact.holderId)
  }
  assert.equal(
    acquired.some((event) => event.holderId === artifact.holderId),
    true,
  )
})

test('取消后的迟到结算不覆盖终态并释放持有', async () => {
  const canvas = await fx.createCanvas('B3 取消竞争')
  const pending = jobOf(
    await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { profileKey: 'depth-async', frameCount: 3 })),
    202,
  )
  const outboxBefore = new Set((await outboxRows(fx)).map((row) => row.id))
  const holdsBefore = fx.platform.holdEvents.length
  const gate = fx.platform.pauseNextHold()
  const settling = fx.reconcile(fx.projectA.id, pending.id)
  let released = false
  const release = (): void => {
    if (released) return
    released = true
    gate.release()
  }
  try {
    await withTimeout(gate.started, '等待持有请求')
    const cancelled = jobOf(await fx.cancel(fx.projectA.id, pending.id), 202)
    assert.equal(cancelled.status, 'cancelled')
    assert.equal(cancelled.result, null)
    assert.equal(cancelled.writeback, null)
    release()
    const settled = jobOf(await withTimeout(settling, '等待迟到结算'), 200)
    assert.equal(settled.status, 'cancelled')
    assert.equal(settled.id, pending.id)
    assert.equal(settled.result, null)
    assert.equal(settled.writeback, null)
    assert.equal(settled.videoAvailable, false)
  } finally {
    release()
  }
  assert.equal((await artifactsOf(fx, pending.id)).length, 0)
  assert.equal((await canvasSnapshot(fx, canvas.id)).version, 1)
  const added = await newOutboxSince(fx, outboxBefore)
  assert.equal(added.length, 1)
  assert.equal(added[0]?.status, 'done')
  assert.equal(added[0]?.attempts, 0)
  const events = fx.platform.holdEvents.slice(holdsBefore)
  assert.ok(events.some((event) => event.action === 'acquire' && event.outcome === 'active'))
  assert.ok(events.some((event) => event.action === 'release' && event.outcome === 'released'))
  assertNoActiveHold(fx, events)
  const row = await jobRow(fx, pending.id)
  assert.equal(row.status, 'cancelled')
})

test('结算时画布版本冲突释放持有并保持画布与任务终态一致', async () => {
  const canvas = await fx.createCanvas('B3 画布冲突')
  const pending = jobOf(
    await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { profileKey: 'depth-async', frameCount: 3 })),
    202,
  )
  const outboxBefore = new Set((await outboxRows(fx)).map((row) => row.id))
  const holdsBefore = fx.platform.holdEvents.length
  const gate = fx.platform.pauseNextHold()
  const settling = fx.reconcile(fx.projectA.id, pending.id)
  let released = false
  const release = (): void => {
    if (released) return
    released = true
    gate.release()
  }
  try {
    await withTimeout(gate.started, '等待持有请求')
    const renamed = await fx.renameCanvas(canvas.id, 1, '画布在结算中被修改')
    assert.equal(renamed.version, 2)
    release()
    const settled = jobOf(await withTimeout(settling, '等待冲突结算'), 200)
    assert.equal(settled.status, 'failed')
    assert.equal(settled.result, null)
    assert.equal(settled.writeback, null)
    assert.equal(settled.videoAvailable, false)
    assert.equal(settled.error?.code, 'DEPTH_WRITEBACK_STALE')
    assert.equal(settled.error?.message, '画布已变更或删除，深度结果未回写')
  } finally {
    release()
  }
  assert.equal((await artifactsOf(fx, pending.id)).length, 0)
  const latest = await canvasSnapshot(fx, canvas.id)
  assert.equal(latest.version, 2)
  assert.equal(latest.name, '画布在结算中被修改')
  assert.equal(latest.document.nodes.length, 1)
  assert.equal(latest.document.edges.length, 0)
  assert.equal(latest.document.media.length, 1)
  const added = await newOutboxSince(fx, outboxBefore)
  assert.equal(added.length, 1)
  assert.equal(added[0]?.status, 'done')
  assertNoActiveHold(fx, fx.platform.holdEvents.slice(holdsBefore))
})
