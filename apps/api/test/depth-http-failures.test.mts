import type * as DepthModule from '../src/depth-store.ts'
import { expireDepthOutboxForTest } from '../../../infrastructure/database/support/depth-artifact-probe.mts'
import {
  newOutboxSince,
  outboxRows,
  withTimeout,
  artifactsOf,
  jobRow,
} from './support/depth-artifact-asserts.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  jobOf,
  jobsOf,
  replayedOf,
  startDepthHttpFixture,
  type DepthHttpFixture,
  type DepthJobView,
} from './support/depth-http-fixture.mts'
import type { ApiResponse } from './support/identity-http-client.mts'

process.env.OPTISENSUS_DEPTH_JOB_TIMEOUT_MS = '1200'

let fx: DepthHttpFixture

before(async () => {
  fx = await startDepthHttpFixture()
})

after(async () => {
  await fx?.close()
})

function assertApiError(response: ApiResponse, status: number, code: string, message: string): void {
  assert.equal(response.status, status, response.text)
  assert.deepEqual(response.body, { code, message })
}

async function assertCanvasUntouched(canvasId: string): Promise<void> {
  const canvas = await fx.openCanvas(canvasId)
  assert.equal(canvas.version, 1)
  assert.equal(canvas.document.nodes.length, 1)
  assert.equal(canvas.document.edges.length, 0)
  assert.equal(canvas.document.media.length, 1)
}

function assertJobBlocked(job: DepthJobView, code: string): void {
  assert.equal(job.status, 'failed')
  assert.equal(job.result, null)
  assert.equal(job.writeback, null)
  assert.equal(job.videoAvailable, false)
  assert.equal(job.error?.code, code)
}

function failedJobByProfile(jobs: readonly DepthJobView[], profileKey: string): DepthJobView {
  const job = jobs.find(
    (item) => item.profileKey === profileKey && item.status === 'failed' && item.result === null,
  )
  assert.ok(job, `缺少失败任务 ${profileKey}`)
  return job
}

test('model depth failures and missing trajectory never show success or write back', async () => {
  const canvas = await fx.createCanvas('失败不回写')
  const profileCodes: [string, string, string][] = [
    ['depth-missing', 'MODEL_DEPTH_FRAMES_INVALID', '模型返回的深度帧缺失或不完整，未生成轨迹与回写'],
    ['depth-gap', 'MODEL_DEPTH_FRAMES_INVALID', '模型返回的深度帧缺失或不完整，未生成轨迹与回写'],
    ['depth-order', 'MODEL_DEPTH_FRAMES_INVALID', '模型返回的深度帧缺失或不完整，未生成轨迹与回写'],
    ['depth-values', 'MODEL_DEPTH_OUTPUT_INVALID', '模型深度输出不符合规格，未生成轨迹与回写'],
    ['depth-dims', 'MODEL_DEPTH_OUTPUT_INVALID', '模型深度输出不符合规格，未生成轨迹与回写'],
    ['depth-text', 'MODEL_DEPTH_FRAMES_INVALID', '模型返回的深度帧缺失或不完整，未生成轨迹与回写'],
  ]
  for (const [profileKey, code, message] of profileCodes) {
    const response = await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { profileKey, frameCount: 3 }))
    const job = jobOf(response, 202)
    assertJobBlocked(job, code)
    assert.equal(job.error?.message, message)
    const download = await fx.downloadVideo(fx.projectA.id, job.id)
    assertApiError(download, 409, 'DEPTH_JOB_NOT_SUCCEEDED', '深度任务未成功，暂无深度视频')
    await assertCanvasUntouched(canvas.id)
  }
  const flat = await fx.submit(
    fx.projectA.id,
    fx.canvasJob(canvas, { profileKey: 'depth-flat', frameCount: 3 }),
  )
  assertApiError(flat, 422, 'DEPTH_TRAJECTORY_INCOMPLETE', '第 0 帧缺少可跟踪前景，轨迹不完整')
  const jobs = jobsOf(await fx.listJobs(fx.projectA.id))
  const flatJob = failedJobByProfile(jobs, 'depth-flat')
  assertJobBlocked(flatJob, 'DEPTH_TRAJECTORY_INCOMPLETE')
  assert.equal(flatJob.error?.message, '第 0 帧缺少可跟踪前景，轨迹不完整')
  await assertCanvasUntouched(canvas.id)
})

test('segment seam defects fail explicitly for sync and async jobs without artifacts', async () => {
  const canvas = await fx.createCanvas('接缝校验')
  for (const profileKey of ['depth-track-seam-missing', 'depth-track-seam-dims']) {
    const response = await fx.submit(
      fx.projectA.id,
      fx.canvasJob(canvas, {
        profileKey,
        frameCount: 6,
        segmentFrameLimit: 4,
        segmentOverlapFrames: 1,
      }),
    )
    assert.equal(response.status, 422, response.text)
    const body = response.body as { code: string; message: string }
    assert.equal(body.code, 'DEPTH_SEAM_INVALID')
    assert.match(body.message, /^分段接缝不连续：/u)
    await assertCanvasUntouched(canvas.id)
  }
  const jobs = jobsOf(await fx.listJobs(fx.projectA.id))
  for (const profileKey of ['depth-track-seam-missing', 'depth-track-seam-dims']) {
    const job = failedJobByProfile(jobs, profileKey)
    assertJobBlocked(job, 'DEPTH_SEAM_INVALID')
    const download = await fx.downloadVideo(fx.projectA.id, job.id)
    assertApiError(download, 409, 'DEPTH_JOB_NOT_SUCCEEDED', '深度任务未成功，暂无深度视频')
  }
  const pending = jobOf(
    await fx.submit(
      fx.projectA.id,
      fx.canvasJob(canvas, {
        profileKey: 'depth-track-seam-missing-async',
        frameCount: 6,
        segmentFrameLimit: 4,
        segmentOverlapFrames: 1,
      }),
    ),
    202,
  )
  assert.equal(pending.status, 'pending')
  const settled = jobOf(await fx.reconcile(fx.projectA.id, pending.id), 200)
  assertJobBlocked(settled, 'DEPTH_SEAM_INVALID')
  assert.match(settled.error?.message ?? '', /^分段接缝不连续：/u)
  await assertCanvasUntouched(canvas.id)
})

test('async model failures stay failed and async unordered frames still reorder', async () => {
  const canvas = await fx.createCanvas('异步失败')
  const cases: [string, string, string][] = [
    ['depth-async-text', 'MODEL_DEPTH_FRAMES_INVALID', 'failed'],
    ['depth-missing-async', 'MODEL_DEPTH_FRAMES_INVALID', 'failed'],
    ['depth-flat-async', 'DEPTH_TRAJECTORY_INCOMPLETE', 'succeeded'],
  ]
  for (const [profileKey, code, invocationStatus] of cases) {
    const pending = jobOf(
      await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { profileKey, frameCount: 3 })),
      202,
    )
    assert.equal(pending.status, 'pending')
    const settled = jobOf(await fx.reconcile(fx.projectA.id, pending.id), 200)
    assertJobBlocked(settled, code)
    assert.equal(settled.invocations[0]?.status, invocationStatus)
    await assertCanvasUntouched(canvas.id)
  }
  const unorderedCanvas = await fx.createCanvas('异步乱序')
  const pending = jobOf(
    await fx.submit(
      fx.projectA.id,
      fx.canvasJob(unorderedCanvas, { profileKey: 'depth-unordered-async', frameCount: 3 }),
    ),
    202,
  )
  assert.equal(pending.status, 'pending')
  const job = jobOf(await fx.reconcile(fx.projectA.id, pending.id), 200)
  assert.equal(job.status, 'succeeded')
  assert.ok(job.result)
  assert.equal(job.result.reorderedFrames, 2)
  assert.equal(job.result.trajectory.trackedFrames, 3)
  assert.equal((await fx.openCanvas(unorderedCanvas.id)).version, 2)
})

test('bailian depth capability is blocked explicitly and never falls back to text', async () => {
  const canvas = await fx.createCanvas('百炼阻断')
  const body = fx.canvasJob(canvas, { profileKey: 'depth-bailian', frameCount: 3 })
  const requestsBefore = fx.harness.simulator.requests.length
  const operationsBefore = fx.harness.simulator.operations.length
  const first = await fx.submit(fx.projectA.id, body)
  assertApiError(first, 422, 'MODEL_DEPTH_UNSUPPORTED', '模型供应商不支持逐帧深度输出')
  assert.equal(fx.harness.simulator.requests.length, requestsBefore + 1)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  const jobs = jobsOf(await fx.listJobs(fx.projectA.id))
  const blocked = failedJobByProfile(jobs, 'depth-bailian')
  assertJobBlocked(blocked, 'MODEL_DEPTH_UNSUPPORTED')
  assert.equal(blocked.error?.message, '模型供应商不支持逐帧深度输出')
  await assertCanvasUntouched(canvas.id)
  const retry = await fx.submit(fx.projectA.id, body)
  assert.equal(retry.status, 200, retry.text)
  assert.equal(replayedOf(retry, 200), true)
  const replayed = jobOf(retry, 200)
  assert.equal(replayed.id, blocked.id)
  assertJobBlocked(replayed, 'MODEL_DEPTH_UNSUPPORTED')
  assert.equal(fx.harness.simulator.requests.length, requestsBefore + 1)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
})

test('cancel stops pending depth jobs without writeback, artifacts or late settlement', async () => {
  const canvas = await fx.createCanvas('取消不回写')
  const pending = jobOf(
    await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { profileKey: 'depth-async', frameCount: 3 })),
    202,
  )
  assert.equal(pending.status, 'pending')
  const cancel = await fx.cancel(fx.projectA.id, pending.id)
  const cancelled = jobOf(cancel, 202)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.result, null)
  assert.equal(cancelled.writeback, null)
  assert.equal(cancelled.videoAvailable, false)
  assert.deepEqual(cancelled.error, {
    code: 'DEPTH_CANCELLED',
    message: '深度任务已取消，未回写画布',
    reason: 'cancelled',
  })
  assert.equal(typeof cancelled.cancelRequestedAt, 'string')
  assert.equal(typeof cancelled.completedAt, 'string')
  assert.equal(cancelled.invocations[0]?.status, 'cancelled')
  assert.ok(fx.harness.simulator.operations.some((op) => op.kind === 'cancel'))
  await assertCanvasUntouched(canvas.id)
  const download = await fx.downloadVideo(fx.projectA.id, cancelled.id)
  assertApiError(download, 409, 'DEPTH_JOB_NOT_SUCCEEDED', '深度任务未成功，暂无深度视频')
  const operationsAfterCancel = fx.harness.simulator.operations.length
  const reconciled = jobOf(await fx.reconcile(fx.projectA.id, cancelled.id), 200)
  assert.equal(reconciled.status, 'cancelled')
  assert.equal(fx.harness.simulator.operations.length, operationsAfterCancel)
  const replay = await fx.cancel(fx.projectA.id, cancelled.id)
  assert.equal(replay.status, 200, replay.text)
  assert.equal(replayedOf(replay, 200), true)
  assert.equal(jobOf(replay, 200).status, 'cancelled')
  assert.equal(fx.harness.simulator.operations.length, operationsAfterCancel)
  const syncCanvas = await fx.createCanvas('同步取消拒绝')
  const done = jobOf(await fx.submit(fx.projectA.id, fx.canvasJob(syncCanvas, { frameCount: 3 })), 202)
  assert.equal(done.status, 'succeeded')
  const late = await fx.cancel(fx.projectA.id, done.id)
  assertApiError(late, 409, 'DEPTH_JOB_NOT_CANCELLABLE', '深度任务已结束，无法取消')
  assert.equal((await fx.openCanvas(syncCanvas.id)).version, 2)
})

test('cancel records unsupported provider cancel but still blocks writeback', async () => {
  const canvas = await fx.createCanvas('取消不支持')
  const pending = jobOf(
    await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { profileKey: 'depth-nocancel', frameCount: 3 })),
    202,
  )
  assert.equal(pending.status, 'pending')
  const cancelled = jobOf(await fx.cancel(fx.projectA.id, pending.id), 202)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.result, null)
  assert.equal(cancelled.writeback, null)
  assert.equal(cancelled.invocations[0]?.cancelErrorCode, 'MODEL_CANCEL_UNSUPPORTED')
  assert.equal(cancelled.invocations[0]?.status, 'pending')
  await assertCanvasUntouched(canvas.id)
  const operationsAfterCancel = fx.harness.simulator.operations.length
  const reconciled = jobOf(await fx.reconcile(fx.projectA.id, cancelled.id), 200)
  assert.equal(reconciled.status, 'cancelled')
  assert.equal(fx.harness.simulator.operations.length, operationsAfterCancel)
  const download = await fx.downloadVideo(fx.projectA.id, cancelled.id)
  assertApiError(download, 409, 'DEPTH_JOB_NOT_SUCCEEDED', '深度任务未成功，暂无深度视频')
})

test('pending depth job times out without writeback or artifact', async () => {
  const canvas = await fx.createCanvas('超时不回写')
  const pending = jobOf(
    await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { profileKey: 'depth-async', frameCount: 3 })),
    202,
  )
  assert.equal(pending.status, 'pending')
  await new Promise((resolve) => setTimeout(resolve, 1350))
  const timedOut = jobOf(await fx.reconcile(fx.projectA.id, pending.id), 200)
  assert.equal(timedOut.status, 'timed_out')
  assert.equal(timedOut.result, null)
  assert.equal(timedOut.writeback, null)
  assert.equal(timedOut.videoAvailable, false)
  assert.deepEqual(timedOut.error, {
    code: 'DEPTH_JOB_TIMEOUT',
    message: '深度任务超时，未回写画布',
    reason: 'deadline_exceeded',
    status: 504,
  })
  assert.equal(typeof timedOut.completedAt, 'string')
  assert.equal(timedOut.invocations[0]?.status, 'cancelled')
  assert.ok(fx.harness.simulator.operations.some((op) => op.kind === 'cancel'))
  await assertCanvasUntouched(canvas.id)
  const download = await fx.downloadVideo(fx.projectA.id, timedOut.id)
  assertApiError(download, 409, 'DEPTH_JOB_NOT_SUCCEEDED', '深度任务未成功，暂无深度视频')
  const operationsAfter = fx.harness.simulator.operations.length
  const again = jobOf(await fx.reconcile(fx.projectA.id, timedOut.id), 200)
  assert.equal(again.status, 'timed_out')
  assert.deepEqual(again.error, timedOut.error)
  assert.equal(fx.harness.simulator.operations.length, operationsAfter)
})

test('async completion rejects stale changed or deleted canvas without writeback', async () => {
  const changedCanvas = await fx.createCanvas('待改画布')
  const pending = jobOf(
    await fx.submit(
      fx.projectA.id,
      fx.canvasJob(changedCanvas, { profileKey: 'depth-async', frameCount: 3 }),
    ),
    202,
  )
  const renamed = await fx.renameCanvas(changedCanvas.id, 1, '画布已变更')
  assert.equal(renamed.version, 2)
  const stale = jobOf(await fx.reconcile(fx.projectA.id, pending.id), 200)
  assertJobBlocked(stale, 'DEPTH_WRITEBACK_STALE')
  assert.deepEqual(stale.error, {
    code: 'DEPTH_WRITEBACK_STALE',
    message: '画布已变更或删除，深度结果未回写',
    reason: 'canvas_stale',
    status: 409,
  })
  const afterRename = await fx.openCanvas(changedCanvas.id)
  assert.equal(afterRename.version, 2)
  assert.equal(afterRename.name, '画布已变更')
  assert.equal(afterRename.document.nodes.length, 1)
  assert.equal(afterRename.document.edges.length, 0)
  assert.equal(afterRename.document.media.length, 1)
  const download = await fx.downloadVideo(fx.projectA.id, stale.id)
  assertApiError(download, 409, 'DEPTH_JOB_NOT_SUCCEEDED', '深度任务未成功，暂无深度视频')

  const deletedCanvas = await fx.createCanvas('待删画布')
  const pendingDelete = jobOf(
    await fx.submit(
      fx.projectA.id,
      fx.canvasJob(deletedCanvas, { profileKey: 'depth-async', frameCount: 3 }),
    ),
    202,
  )
  await fx.deleteCanvas(deletedCanvas.id, 1)
  const staleDelete = jobOf(await fx.reconcile(fx.projectA.id, pendingDelete.id), 200)
  assertJobBlocked(staleDelete, 'DEPTH_WRITEBACK_STALE')
  const reopened = await fx.harness.request(
    `/v1/workbench/workspaces/${fx.sc.group.workspaceId}/workbenches/ic/canvases/${deletedCanvas.id}`,
    { cookie: fx.sc.group.account.cookie },
  )
  assert.equal(reopened.status, 404, reopened.text)
  assert.equal((reopened.body as { code?: string }).code, 'CANVAS_PROJECT_NOT_FOUND')
})

for (const reclaimed of [false, true]) {
  test(`IC-016 持有晚于结算租约过期，${reclaimed ? '已补偿后迟到且释放失败仍可重试' : '未重领也不能提交'}`, async () => {
    const mod = (await import(new URL('../dist/depth-store.js', import.meta.url).href)) as typeof DepthModule
    const store = await mod.connectDepthStore(fx.harness.space.runtimeEnv.OPTISENSUS_CANVAS_DATABASE_URL!)
    const canvas = await fx.createCanvas('结算租约过期')
    const pending = jobOf(
      await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { profileKey: 'depth-async', frameCount: 3 })),
      202,
    )
    const beforeIds = new Set((await outboxRows(fx)).map((row) => row.id))
    const gate = fx.platform.pauseNextHold()
    const settling = fx.reconcile(fx.projectA.id, pending.id)
    try {
      await withTimeout(gate.started, '等待平台持有')
      const [original] = await newOutboxSince(fx, beforeIds)
      assert.ok(original?.leaseOwner)
      await expireDepthOutboxForTest(fx.canvasDb, original.id, original.leaseOwner)
      if (reclaimed) {
        const worker = await store.claimOutboxLease(
          original.id,
          'worker',
          new Date(),
          new Date(Date.now() + 60000),
        )
        assert.ok(worker?.leaseOwner)
        assert.equal(fx.platform.isHeld(original.platformVersionId, original.holderId), false)
        assert.equal(await store.markOutboxDone(original.id, new Date(), worker.leaseOwner), true)
        fx.platform.failNext('release', { status: 503 })
      }
      const submits = () => fx.harness.simulator.operations.filter((op) => op.kind === 'submit').length
      const submitted = submits()
      gate.release()
      const stale = jobOf(await withTimeout(settling, '等待结算回滚'), 200)
      assert.equal(stale.id, pending.id)
      assert.equal(stale.status, 'pending')
      assert.equal(stale.videoAvailable, false)
      assert.equal((await jobRow(fx, pending.id)).status, 'pending')
      assert.equal((await artifactsOf(fx, pending.id)).length, 0)
      await assertCanvasUntouched(canvas.id)
      assert.equal(fx.platform.isHeld(original.platformVersionId, original.holderId), reclaimed)
      if (reclaimed) {
        const rows = await store.claimableOutbox(new Date(), 100)
        const retry = rows.find((row) => row.holderId === original.holderId)
        assert.ok(retry)
        assert.equal(retry.platformVersionId, original.platformVersionId)
        assert.equal(retry.attempts, 1)
      }
      const resumed = jobOf(await fx.reconcile(fx.projectA.id, pending.id), 200)
      assert.equal(resumed.status, 'succeeded')
      assert.equal(resumed.id, pending.id)
      assert.equal(submits(), submitted)
      assert.equal((await artifactsOf(fx, pending.id)).length, 1)
      assert.equal((await fx.openCanvas(canvas.id)).version, 2)
    } finally {
      gate.release()
      await store.disconnect()
    }
  })
}
