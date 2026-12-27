import assert from 'node:assert/strict'
import {
  canvasDocumentOf,
  CANVAS_SOURCE_NODE,
  type CanvasView,
  type DepthJobView,
} from './depth-http-fixture-data.mts'
import { type loop, profile } from './qa-runtime-mediakit-loop.mts'
import { digest } from './qa-runtime-mediakit-vendor.mts'
type Runtime = Awaited<ReturnType<typeof loop>>
type Video = { assetId: string; sample: { assetVersionId: string; digest: string; mediaType: string } }
async function canvas(r: Runtime, video: Video, size: number) {
  const document = canvasDocumentOf()
  const { assetId, sample } = video
  const metadata = document.nodes[0]!.metadata
  metadata.assetReference = { assetId, versionId: sample.assetVersionId }
  metadata.bytes = size
  Object.assign(document.media[0]!, {
    bytes: size,
    sha256: sample.digest,
    path: 'projects/' + assetId + '/files/source.mp4',
  })
  const res = await r.ctx.client.request(
    '/v1/workbench/workspaces/' + r.group.workspaceId + '/workbenches/ic/canvases',
    { method: 'POST', cookie: r.group.account.cookie, body: { name: '合成深度', document } },
  )
  assert.equal(res.status, 201)
  return (res.body as { canvas: CanvasView }).canvas
}
function canvasRequest(video: Video, { id, version }: Pick<CanvasView, 'id' | 'version'>) {
  const calibration = [0, 29].map((frame) => ({ frame, near: [50 + 2 * frame, 54], far: [330, 146] }))
  return {
    trigger: 'canvas',
    canvasId: id,
    sourceNodeId: CANVAS_SOURCE_NODE,
    expectedVersion: version,
    profileKey: profile('video-depth'),
    idempotencyKey: 'mk-depth-canvas',
    assetId: video.assetId,
    versionId: video.sample.assetVersionId,
    frameCount: 90,
    frameIntervalMs: 100,
    includeMotionTrack: true,
    parameters: { videoDepth: { calibration, cuts: [30, 60] } },
  }
}

export async function depthJob(r: Runtime, video: Video, size: number) {
  const { id, version } = await canvas(r, video, size)
  const path = `/v1/workbench/workspaces/${r.group.workspaceId}/workbenches/ic/projects/${r.project.id}/depth-jobs`
  const cookie = r.group.account.cookie
  const body = canvasRequest(video, { id, version })
  const submit = () => r.ctx.client.request(path, { method: 'POST', cookie, body })
  await checkRevoked(r, submit)
  const empty = await r.ctx.client.request(path, { cookie })
  assert.equal(empty.status, 200)
  assert.deepEqual((empty.body as { jobs: unknown[] }).jobs, [])
  const created = await submit()
  const data = created.body as { job: DepthJobView; code?: string }
  assert.equal(created.status, 202, data.code)
  const job = data.job
  assert.ok(job.invocations[0]?.invocationId, job.error?.code)
  const route = path + '/' + job.id
  const reconcile = await r.ctx.client.request(route + '/reconcile', { method: 'POST', cookie, body: {} })
  assert.equal(reconcile.status, 200, (reconcile.body as { code?: string }).code)
  const stored = (await r.ctx.client.request(route, { cookie })).body as { job: DepthJobView }
  assert.equal(stored.job.status, 'succeeded', stored.job.error?.code)
  const result = checkFrames(stored.job)
  const replay = await submit()
  assert.equal(replay.status, 200)
  const duplicate = replay.body as { job: DepthJobView; replayed: boolean }
  assert.ok(duplicate.replayed)
  assert.equal(duplicate.job.id, job.id)
  const conflict = await r.ctx.client.request(path, {
    method: 'POST',
    cookie,
    body: { ...body, frameCount: 91 },
  })
  assert.equal(conflict.status, 409)
  assert.equal((conflict.body as { code: string }).code, 'DEPTH_IDEMPOTENCY_CONFLICT')
  const overLimit = await r.ctx.client.request(path, {
    method: 'POST',
    cookie,
    body: { ...body, idempotencyKey: 'mk-depth-over-limit', frameCount: 5401 },
  })
  assert.equal(overLimit.status, 400)
  assert.equal((overLimit.body as { code: string }).code, 'INVALID_DEPTH_REQUEST')
  const bytes = await fetch(r.business + route + '/video', {
    headers: { cookie },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  assert.equal(bytes.status, 200)
  assert.equal(digest(Buffer.from(await bytes.arrayBuffer())), result.depthVideo.sha256)
  return job.invocations[0].invocationId
}

function checkFrames(job: DepthJobView) {
  const result = job.result
  assert.ok(result)
  const meta = (
    result as typeof result & {
      videoDepth: { inverted: boolean; shots: { tracked: number }[]; timeline: { sourcePts: number[] } }
    }
  ).videoDepth
  assert.equal(meta.inverted, false)
  assert.deepEqual(
    meta.shots.map((shot) => shot.tracked),
    [29, 29, 0],
  )
  assert.equal(meta.timeline.sourcePts.length, 90)
  assert.equal(result.depthVideo.frameCount, 90)
  assert.equal(result.depthVideo.durationMs, 3000)
  return result
}

async function checkRevoked(r: Runtime, submit: () => Promise<{ status: number; body: unknown }>) {
  const endpoint = 'profiles/' + profile('video-depth') + '/authorization'
  await r.post(endpoint, { state: 'revoked' }, 200)
  const res = await submit()
  assert.equal(res.status, 422)
  assert.equal((res.body as { code: string }).code, 'INVALID_DEPTH_REQUEST')
  await r.post(endpoint, { state: 'active' }, 200)
}
