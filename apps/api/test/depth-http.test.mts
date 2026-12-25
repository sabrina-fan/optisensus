import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, before, test } from 'node:test'
import {
  CANVAS_SOURCE_NODE,
  REMAKE_ASSET,
  REMAKE_REFERENCE,
  REMAKE_SHA,
  REMAKE_VERSION,
  SOURCE_SHA,
  SOURCE_VERSION,
  jobOf,
  jobsOf,
  replayedOf,
  startDepthHttpFixture,
  type CanvasView,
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

function assertNoInternalLeak(response: ApiResponse): void {
  for (const field of [
    'ownerNamespace',
    'owner_namespace',
    'workspaceId',
    'workspace_id',
    'createdByUserId',
    'requestHash',
    'idempotencyKey',
  ]) {
    assert.ok(!response.text.includes(field), `响应不得包含内部字段 ${field}`)
  }
}

function assertApiError(response: ApiResponse, status: number, code: string, message: string): void {
  assert.equal(response.status, status, response.text)
  assert.deepEqual(response.body, { code, message })
  assertNoInternalLeak(response)
}

function assertTrackedResult(job: DepthJobView): void {
  assert.ok(job.result)
  assert.deepEqual(job.result.source, {
    assetVersionId: SOURCE_VERSION,
    digest: SOURCE_SHA,
    mediaType: 'video/mp4',
  })
  assert.equal(job.result.frameCount, 6)
  assert.equal(job.result.frameIntervalMs, 100)
  assert.deepEqual(job.result.dimensions, { width: 32, height: 18 })
  assert.equal(job.result.reorderedFrames, 0)
  assert.equal(job.result.seam.segmentCount, 1)
  assert.equal(job.result.trajectory.algorithm, 'depth-centroid-v1')
  assert.equal(job.result.trajectory.trackedFrames, 6)
  assert.equal(job.result.trajectory.cameraCompensated, false)
  assert.deepEqual(
    job.result.trajectory.keys.map((key) => key.frameIndex),
    [0, 2, 4, 5],
  )
  assert.ok((job.result.trajectory.keys.at(-1)?.dx ?? 0) > 0.2)
  assert.equal(job.result.depthVideo.contentType, 'video/x-msvideo')
  assert.equal(job.result.depthVideo.width, 256)
  assert.equal(job.result.depthVideo.height, 144)
  assert.equal(job.result.depthVideo.frameCount, 6)
  assert.equal(job.result.depthVideo.durationMs, 600)
  assert.ok(job.result.depthVideo.bytes > 0)
  assert.match(job.result.depthVideo.sha256, /^[0-9a-f]{64}$/u)
  assert.deepEqual(job.invocations, [
    {
      segmentIndex: 0,
      startFrame: 0,
      endFrame: 6,
      frameCount: 6,
      status: 'succeeded',
      invocationId: job.invocations[0]?.invocationId,
    },
  ])
}

function assertWrittenCanvas(updated: CanvasView, job: DepthJobView): void {
  assert.ok(job.result)
  assert.equal(updated.version, 2)
  const videoNode = updated.document.nodes.find((node) => node.id === `depth-video-${job.id}`)
  assert.ok(videoNode)
  assert.equal(videoNode.type, 'video')
  assert.equal(videoNode.metadata.derivedKind, 'depth-video')
  assert.equal(videoNode.metadata.status, 'success')
  assert.equal(videoNode.metadata.bytes, job.result.depthVideo.bytes)
  assert.equal(videoNode.metadata.sha256, job.result.depthVideo.sha256)
  assert.equal(videoNode.metadata.jobId, job.id)
  assert.equal(videoNode.metadata.sourceNodeId, CANVAS_SOURCE_NODE)
  const trajectoryNode = updated.document.nodes.find((node) => node.id === `depth-trajectory-${job.id}`)
  assert.ok(trajectoryNode)
  assert.equal(trajectoryNode.type, 'config')
  assert.equal(trajectoryNode.metadata.derivedKind, 'depth-trajectory')
  assert.equal(trajectoryNode.metadata.status, 'success')
  assert.deepEqual(trajectoryNode.metadata.keys, job.result.trajectory.keys)
  assert.equal(updated.document.edges.length, 2)
  assert.equal(updated.document.edges[0]?.fromNodeId, CANVAS_SOURCE_NODE)
  assert.equal(updated.document.edges[0]?.toNodeId, `depth-video-${job.id}`)
  assert.equal(updated.document.edges[1]?.fromNodeId, `depth-video-${job.id}`)
  assert.equal(updated.document.edges[1]?.toNodeId, `depth-trajectory-${job.id}`)
  const media = updated.document.media.find((entry) => entry.storageKey === `depth_video:${job.id}`)
  assert.ok(media)
  assert.equal(media.mimeType, 'video/x-msvideo')
  assert.equal(media.bytes, job.result.depthVideo.bytes)
  assert.equal(media.sha256, job.result.depthVideo.sha256)
  assert.equal(updated.document.nodes.length, 3)
}

function assertDepthDownload(download: ApiResponse, job: DepthJobView): void {
  assert.ok(job.result)
  assert.equal(download.status, 200, download.text)
  assert.equal(download.headers.get('content-type'), 'video/x-msvideo')
  assert.match(download.headers.get('content-disposition') ?? '', /^attachment; filename="depth-.*\.avi"$/u)
  assert.equal(download.headers.get('content-length'), String(download.bytes.length))
  assert.equal(download.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(download.headers.get('x-depth-frames'), '6')
  assert.equal(download.headers.get('x-depth-interval-ms'), '100')
  assert.equal(download.headers.get('x-depth-sha256'), job.result.depthVideo.sha256)
  assert.equal(download.bytes.subarray(0, 4).toString('ascii'), 'RIFF')
  assert.equal(download.bytes.subarray(8, 12).toString('ascii'), 'AVI ')
  assert.ok(download.bytes.includes(Buffer.from('MJPG', 'ascii')))
  assert.ok(download.bytes.includes(Buffer.from('00dc', 'ascii')))
  assert.ok(download.bytes.includes(Buffer.from('idx1', 'ascii')))
  assert.equal(createHash('sha256').update(download.bytes).digest('hex'), job.result.depthVideo.sha256)
}

test('canvas depth submit writes back depth video, trajectory and media atomically', async () => {
  const canvas = await fx.createCanvas()
  assert.equal(canvas.version, 1)
  const body = fx.canvasJob(canvas)
  const response = await fx.submit(fx.projectA.id, body)
  const job = jobOf(response, 202)
  assert.equal(replayedOf(response, 202), false)
  assert.equal(job.status, 'succeeded')
  assert.equal(job.trigger, 'canvas')
  assert.equal(job.purpose, 'vision.depth')
  assert.equal(job.canvasId, canvas.id)
  assert.equal(job.canvasBaseVersion, 1)
  assert.equal(job.videoAvailable, true)
  assert.equal(job.error, null)
  assertTrackedResult(job)
  const updated = await fx.openCanvas(canvas.id)
  assertWrittenCanvas(updated, job)
  const download = await fx.downloadVideo(fx.projectA.id, job.id)
  assertDepthDownload(download, job)
  const fetched = await fx.getJob(fx.projectA.id, job.id)
  assert.equal(fetched.status, 200, fetched.text)
  assert.deepEqual(jobOf(fetched, 200).result, job.result)
  const listed = jobsOf(await fx.listJobs(fx.projectA.id))
  assert.ok(listed.some((item) => item.id === job.id))
  assertNoInternalLeak(response)
  assertNoInternalLeak(fetched)
})

test('canvas depth compensates camera motion and blocks invalid tracking output', async () => {
  const canvas = await fx.createCanvas()
  const body = fx.canvasJob(canvas, {
    cameraMotion: [
      { frame: 0, dx: 0, dy: 0 },
      { frame: 5, dx: 0.3125, dy: 0 },
    ],
  })
  const job = jobOf(await fx.submit(fx.projectA.id, body), 202)
  assert.equal(job.status, 'succeeded')
  assert.deepEqual(job.cameraMotion, body.cameraMotion)
  assert.ok(job.result)
  assert.equal(job.result.trajectory.cameraCompensated, true)
  assert.deepEqual(
    job.result.trajectory.keys.map((key) => key.frameIndex),
    [0, 2, 4, 5],
  )
  for (const key of job.result.trajectory.keys) {
    assert.ok(Math.abs(key.dx) < 1e-6, `dx 应补偿为 0，实际 ${key.dx}`)
    assert.ok(Math.abs(key.dy) < 1e-6, `dy 应保持 0，实际 ${key.dy}`)
  }
  const updated = await fx.openCanvas(canvas.id)
  const node = updated.document.nodes.find((item) => item.id === `depth-trajectory-${job.id}`)
  assert.ok(node)
  assert.equal(node.metadata.cameraCompensated, true)
  assert.deepEqual(node.metadata.keys, job.result.trajectory.keys)
})

function assertSeamCalls(fx: DepthHttpFixture, requestsBefore: number, job: DepthJobView): void {
  assert.deepEqual(
    job.invocations.map((item) => ({
      segmentIndex: item.segmentIndex,
      startFrame: item.startFrame,
      endFrame: item.endFrame,
      frameCount: item.frameCount,
      status: item.status,
    })),
    [
      { segmentIndex: 0, startFrame: 0, endFrame: 4, frameCount: 4, status: 'succeeded' },
      { segmentIndex: 1, startFrame: 3, endFrame: 6, frameCount: 3, status: 'succeeded' },
    ],
  )
  const submits = fx.harness.simulator.requests
    .slice(requestsBefore)
    .filter((record) => record.method === 'POST' && record.path === '/v1/models/invocations')
  assert.equal(submits.length, 2)
  const first = submits[0]?.body as {
    parameters: Record<string, unknown>
    input: { depth: { frameCount: number } }
    idempotencyKey: string
  }
  const second = submits[1]?.body as {
    parameters: Record<string, unknown>
    input: { depth: { frameCount: number } }
    idempotencyKey: string
  }
  assert.deepEqual(first.parameters, { depthRangeStartFrame: 0, depthRangeEndFrame: 4 })
  assert.deepEqual(second.parameters, { depthRangeStartFrame: 3, depthRangeEndFrame: 6 })
  assert.equal(first.input.depth.frameCount, 4)
  assert.equal(second.input.depth.frameCount, 3)
  assert.notEqual(first.idempotencyKey, second.idempotencyKey)
  assert.match(first.idempotencyKey, /^depth-seg-[0-9a-f]+$/u)
}

test('canvas depth splits long sequences, blends overlap seams and keeps frame timeline', async () => {
  const canvas = await fx.createCanvas()
  const requestsBefore = fx.harness.simulator.requests.length
  const body = fx.canvasJob(canvas, { frameCount: 6, segmentFrameLimit: 4, segmentOverlapFrames: 1 })
  const job = jobOf(await fx.submit(fx.projectA.id, body), 202)
  assert.equal(job.status, 'succeeded')
  assert.deepEqual(job.parameters, {})
  assert.equal(job.segmentFrameLimit, 4)
  assert.equal(job.segmentOverlapFrames, 1)
  assert.equal(job.segmentCount, 2)
  assert.ok(job.result)
  assert.equal(job.result.segmentCount, 2)
  assert.deepEqual(job.result.seam, {
    segmentCount: 2,
    boundaryCount: 1,
    overlapFrames: 1,
    fusedFrames: 1,
  })
  assert.deepEqual(job.result.dimensions, { width: 32, height: 18 })
  assert.equal(job.result.trajectory.trackedFrames, 6)
  assert.equal(job.result.frameCount, 6)
  assert.equal(job.result.depthVideo.frameCount, 6)
  assert.equal(job.result.depthVideo.durationMs, 600)
  assertSeamCalls(fx, requestsBefore, job)
  assert.equal(job.result.reorderedFrames, 0)
  const updated = await fx.openCanvas(canvas.id)
  assert.equal(updated.version, 2)
  assert.equal(updated.document.nodes.length, 3)
})

test('cloud depth reorders unordered frames, supports base profile and default timeline', async () => {
  const canvas = await fx.createCanvas()
  const unordered = fx.canvasJob(canvas, { profileKey: 'depth-unordered', frameCount: 3 })
  const reordered = jobOf(await fx.submit(fx.projectA.id, unordered), 202)
  assert.equal(reordered.status, 'succeeded')
  assert.ok(reordered.result)
  assert.equal(reordered.result.reorderedFrames, 2)
  assert.deepEqual(reordered.result.dimensions, { width: 2, height: 2 })
  assert.equal(reordered.result.trajectory.trackedFrames, 3)
  assert.equal(reordered.result.depthVideo.frameCount, 3)
  assert.equal(reordered.result.depthVideo.width, 256)
  assert.equal(reordered.result.depthVideo.height, 256)
  assert.equal(reordered.result.depthVideo.durationMs, 300)
  const second = await fx.createCanvas()
  const base = jobOf(
    await fx.submit(fx.projectA.id, fx.canvasJob(second, { profileKey: 'depth-default', frameCount: 3 })),
    202,
  )
  assert.equal(base.status, 'succeeded')
  assert.ok(base.result)
  assert.equal(base.result.trajectory.trackedFrames, 3)
  assert.equal(base.result.depthVideo.durationMs, 300)
  assert.equal((await fx.openCanvas(second.id)).version, 2)
})

test('canvas depth runs asynchronously and settles only on reconcile', async () => {
  const canvas = await fx.createCanvas()
  const operationsBefore = fx.harness.simulator.operations.length
  const response = await fx.submit(
    fx.projectA.id,
    fx.canvasJob(canvas, { profileKey: 'depth-async', frameCount: 3 }),
  )
  const pending = jobOf(response, 202)
  assert.equal(pending.status, 'pending')
  assert.equal(pending.videoAvailable, false)
  assert.equal(pending.result, null)
  assert.equal(pending.writeback, null)
  assert.equal(typeof pending.submittedAt, 'string')
  assert.equal(pending.completedAt, null)
  assert.equal(pending.invocations[0]?.status, 'pending')
  assert.equal((await fx.openCanvas(canvas.id)).version, 1)
  const notReady = await fx.downloadVideo(fx.projectA.id, pending.id)
  assertApiError(notReady, 409, 'DEPTH_JOB_NOT_SUCCEEDED', '深度任务未成功，暂无深度视频')
  const reconciled = jobOf(await fx.reconcile(fx.projectA.id, pending.id), 200)
  assert.equal(reconciled.status, 'succeeded')
  assert.ok(reconciled.result)
  assert.equal(reconciled.videoAvailable, true)
  assert.equal(reconciled.invocations[0]?.status, 'succeeded')
  assert.equal(typeof reconciled.completedAt, 'string')
  const operationsAfter = fx.harness.simulator.operations.length
  assert.ok(operationsAfter > operationsBefore)
  assert.ok(fx.harness.simulator.operations.slice(operationsBefore).some((op) => op.kind === 'lookup'))
  assert.equal((await fx.openCanvas(canvas.id)).version, 2)
  const again = jobOf(await fx.reconcile(fx.projectA.id, pending.id), 200)
  assert.equal(again.status, 'succeeded')
  assert.deepEqual(again.result, reconciled.result)
  assert.equal(fx.harness.simulator.operations.length, operationsAfter)
})

test('remake depth async track succeeds without writing any canvas', async () => {
  const untouched = await fx.createCanvas('复刻不改画布')
  const body = fx.remakeJob({
    profileKey: 'depth-track-async',
    frameCount: 5,
    frameIntervalMs: 120,
    cameraMotion: [
      { frame: 0, dx: 0, dy: 0 },
      { frame: 4, dx: 0.25, dy: 0 },
    ],
  })
  const pending = jobOf(await fx.submit(fx.projectA.id, body), 202)
  assert.equal(pending.trigger, 'remake')
  assert.equal(pending.status, 'pending')
  assert.equal(pending.referenceId, REMAKE_REFERENCE)
  assert.equal(pending.canvasId, null)
  assert.equal(pending.sourceNodeId, null)
  assert.equal(pending.canvasBaseVersion, null)
  assert.deepEqual(pending.source, {
    assetId: REMAKE_ASSET,
    versionId: REMAKE_VERSION,
    sha256: REMAKE_SHA,
    mediaType: 'video/mp4',
  })
  const job = jobOf(await fx.reconcile(fx.projectA.id, pending.id), 200)
  assert.equal(job.status, 'succeeded')
  assert.deepEqual(job.writeback, { status: 'not_applicable', reason: 'remake_reference' })
  assert.ok(job.result)
  assert.deepEqual(job.result.source, {
    assetVersionId: REMAKE_VERSION,
    digest: REMAKE_SHA,
    mediaType: 'video/mp4',
  })
  assert.deepEqual(job.result.dimensions, { width: 32, height: 18 })
  assert.equal(job.result.frameCount, 5)
  assert.equal(job.result.frameIntervalMs, 120)
  assert.equal(job.result.trajectory.trackedFrames, 5)
  assert.equal(job.result.trajectory.cameraCompensated, true)
  for (const key of job.result.trajectory.keys) assert.ok(Math.abs(key.dx) < 1e-6)
  assert.equal(job.result.depthVideo.durationMs, 600)
  const after = await fx.openCanvas(untouched.id)
  assert.equal(after.version, 1)
  assert.equal(after.document.nodes.length, 1)
  assert.equal(after.document.edges.length, 0)
  assert.equal(after.document.media.length, 1)
  const download = await fx.downloadVideo(fx.projectA.id, job.id)
  assert.equal(download.status, 200)
  assert.equal(download.headers.get('x-depth-frames'), '5')
  assert.equal(download.headers.get('x-depth-interval-ms'), '120')
  assert.equal(download.bytes.subarray(0, 4).toString('ascii'), 'RIFF')
})

test('depth submit replays idempotently and rejects changed payload or stale canvas version', async () => {
  const canvas = await fx.createCanvas()
  const body = fx.canvasJob(canvas, { frameCount: 3, frameIntervalMs: 100 })
  const first = jobOf(await fx.submit(fx.projectA.id, body), 202)
  assert.equal(first.status, 'succeeded')
  const requestsBefore = fx.harness.simulator.requests.length
  const replayResponse = await fx.submit(fx.projectA.id, body)
  assert.equal(replayResponse.status, 200, replayResponse.text)
  assert.equal(replayedOf(replayResponse, 200), true)
  const replay = jobOf(replayResponse, 200)
  assert.equal(replay.id, first.id)
  assert.deepEqual(replay.result, first.result)
  assert.deepEqual(replay.writeback, first.writeback)
  assert.equal(fx.harness.simulator.requests.length, requestsBefore)
  assert.equal((await fx.openCanvas(canvas.id)).version, 2)
  const conflict = await fx.submit(fx.projectA.id, { ...body, frameCount: 4 })
  assertApiError(conflict, 409, 'DEPTH_IDEMPOTENCY_CONFLICT', '幂等键对应不同深度请求')
  const staleVersion = await fx.submit(
    fx.projectA.id,
    fx.canvasJob(canvas, { idempotencyKey: 'idem-stale-version-1' }),
  )
  assertApiError(staleVersion, 412, 'CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
  assert.equal(fx.harness.simulator.requests.length, requestsBefore)
})
