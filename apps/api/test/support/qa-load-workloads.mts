import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { completeAssetUpload, startAssetUpload, uploadAllParts } from './assets-http-flow.mts'
import type { ApiResponse } from './identity-http-client.mts'
import {
  batchCreation,
  batchOf,
  creationBatchStatus,
  creationResponseBody,
  type CreationBatchStatusView,
  type CreationBatchView,
} from './book-studio-creation-http-support.mts'
import type { UploadedAsset } from './assets-http-flow.mts'
import { ensurePreview, mapPreview, type PreviewRequest } from './preview-http-flow.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import {
  batchRequestOf,
  depthJobBody,
  postDepth,
  type BookFixture,
  type CanvasFixture,
  type QaLoadFixtures,
} from './qa-load-fixtures.mts'
import type { LoadMetrics } from './qa-load-metrics.mts'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const ITEM_DISK_BASE_BYTES = 2 * 1024 * 1024
const DEFAULT_DISK_BUDGET = 64 * 1024 * 1024 * 1024

type PreviewView = {
  state: string
  proxy?: { versionId: string; sha256: string; byteSize: number }
  cache: { hit: boolean; scopeHash: string; state: string }
  playback?: { url: string; method: string }
  lease: { id: string; expiresAt: string } | null
  export?: { usesOriginal?: boolean; sourceVersionId?: string }
}

export type PreviewResult = {
  request: PreviewRequest
  preview: PreviewView
  proxyVersionId: string
  proxySha256: string
  latencyMs: number
  cacheHit: boolean
  playbackVerified: boolean
}

export type UploadResult = {
  latencyMs: number
  byteSize: number
  parts: number
  assetId: string
  versionId: string
}

export type DepthResult = {
  jobId: string
  status: string
  frameCount: number
  trajectoryKeys: number
  writebackCanvasVersion: number | null
  latencyMs: number
  videoBytes: number | null
  videoVerified: boolean
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function syntheticImage(seed: number, byteSize: number): Buffer {
  const bytes = Buffer.alloc(byteSize, seed & 0xff)
  PNG_MAGIC.copy(bytes, 0)
  bytes.writeUInt32BE(seed >>> 0, 8)
  return bytes
}

export async function uploadSyntheticAsset(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
  input: { label: string; seed: number; byteSize?: number },
): Promise<UploadResult> {
  const byteSize = input.byteSize ?? 2 * 1024 * 1024
  const bytes = syntheticImage(input.seed, byteSize)
  const fileName = `${input.label}.png`
  const measured = await metrics.measure(input.label, async () => {
    const { ticket } = await startAssetUpload(env.ctx, env.groups.ic, fixtures.projectIc, {
      fileName,
      contentType: 'image/png',
      byteSize,
    })
    await uploadAllParts(ticket, bytes, 'image/png')
    const response = await completeAssetUpload(env.ctx, env.groups.ic, fixtures.projectIc, {
      uploadId: ticket.uploadId,
      body: { sha256: sha256Hex(bytes), name: fileName, category: 'image', purpose: 'source' },
    })
    const body = response.body as { asset: { id: string }; version: { versionId: string } }
    return { parts: ticket.partCount, assetId: body.asset.id, versionId: body.version.versionId }
  })
  return {
    latencyMs: measured.ms,
    byteSize,
    parts: measured.value.parts,
    assetId: measured.value.assetId,
    versionId: measured.value.versionId,
  }
}

function previewOf(response: ApiResponse): PreviewView {
  const body = response.body as { preview?: PreviewView }
  assert.ok(body.preview, `响应缺少 preview: ${response.text.slice(0, 200)}`)
  return body.preview
}

function assertReadyPreview(response: ApiResponse, expectedHit: boolean): PreviewView {
  assert.equal(response.status, 200, `预览响应异常: ${response.status} ${response.text.slice(0, 300)}`)
  const preview = previewOf(response)
  assert.equal(preview.state, 'ready')
  assert.ok(preview.proxy, '预览缺少代理')
  assert.equal(preview.cache.hit, expectedHit)
  return preview
}

async function verifyPlayback(metrics: LoadMetrics, label: string, preview: PreviewView): Promise<void> {
  assert.ok(preview.playback, '预览缺少播放地址')
  const playbackUrl = preview.playback.url
  const measured = await metrics.measure(`${label}.playback`, async () => {
    const response = await fetch(playbackUrl)
    assert.equal(response.status, 200)
    return Buffer.from(await response.arrayBuffer())
  })
  const proxy = preview.proxy
  assert.ok(proxy)
  assert.equal(measured.value.length, proxy.byteSize)
  assert.equal(sha256Hex(measured.value), proxy.sha256)
}

export type PreviewWorkInput = {
  env: QaLoadEnvironment
  fixtures: QaLoadFixtures
  video: UploadedAsset
  metrics: LoadMetrics
  label: string
  options?: { withPlayback?: boolean; expectedHit?: boolean }
}

export async function ensurePreviewFor(input: PreviewWorkInput): Promise<PreviewResult> {
  const { env, fixtures, video, metrics, label, options = {} } = input
  const request: PreviewRequest = {
    group: env.groups.ic,
    project: fixtures.projectIc,
    assetId: video.asset.id,
    versionId: video.version.versionId,
  }
  const measured = await metrics.measure(label, () => ensurePreview(env.ctx, request))
  const preview = assertReadyPreview(measured.value, options.expectedHit ?? false)
  if (options.withPlayback === true) await verifyPlayback(metrics, label, preview)
  return {
    request,
    preview,
    proxyVersionId: String(preview.proxy?.versionId),
    proxySha256: String(preview.proxy?.sha256),
    latencyMs: measured.ms,
    cacheHit: preview.cache.hit,
    playbackVerified: options.withPlayback === true,
  }
}

export async function mapPreviewOnce(
  env: QaLoadEnvironment,
  request: PreviewRequest,
  metrics: LoadMetrics,
  label: string,
): Promise<void> {
  const response = await metrics.timed(label, () => mapPreview(env.ctx, request, '1'))
  assert.equal(response.status, 200, response.text)
}

async function batchStatusOf(env: QaLoadEnvironment, bookId: string): Promise<CreationBatchStatusView> {
  const response = await creationBatchStatus(env.ctx, env.groups.cy, bookId)
  assert.equal(response.status, 200, response.text)
  return creationResponseBody(response, 200).batchStatus as CreationBatchStatusView
}

function casDelta(after: Record<string, number>, before: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const key of Object.keys(after)) out[key] = (after[key] ?? NaN) - (before[key] ?? NaN)
  return out
}

function expectedReservedBytes(book: BookFixture): number {
  const perDraft = book.drafts.reduce(
    (total, draft) => total + ITEM_DISK_BASE_BYTES + draft.audioByteSize * 2,
    0,
  )
  return perDraft * 5
}

function assertBatchItems(batch: CreationBatchView, book: BookFixture): void {
  const failures = batch.items.filter(({ status }) => status !== 'completed')
  const stages = new Set(failures.map(({ mode, stage, errorCode }) => [mode, stage, errorCode].join('/')))
  assert.equal(batch.status, 'completed', '批次未完成 ' + [...stages].join(', '))
  assert.equal(batch.items.length, 30)
  assert.deepEqual(
    batch.items.map((item) => item.index),
    Array.from({ length: 30 }, (_, index) => index + 1),
  )
  assert.ok(batch.items.every((item) => item.status === 'completed'))
  assert.ok(batch.items.every((item) => item.enroll?.status === 'enrolled'))
  assert.ok(batch.items.every((item) => item.attempts === 1))
  assert.equal(new Set(batch.items.map((item) => item.runId)).size, 30)
  assert.equal(new Set(batch.items.map((item) => item.exportId)).size, 30)
  assert.equal(new Set(batch.items.map((item) => item.enroll?.projectId)).size, 30)
  assert.equal(new Set(batch.items.map((item) => item.enroll?.handoffId)).size, 30)
  for (const draft of book.drafts) {
    assert.equal(batch.items.filter((item) => item.draftId === draft.id).length, 5)
  }
}

function assertBatchSummary(batch: CreationBatchView, book: BookFixture): void {
  const { summary } = batch
  assert.equal(summary.total, 30)
  assert.equal(summary.completed, 30)
  assert.equal(summary.failed, 0)
  assert.equal(summary.pending, 0)
  assert.equal(summary.running, 0)
  assert.equal(summary.enrolled, 30)
  assert.equal(summary.enrollFailed, 0)
  assert.equal(summary.concurrency.maxParallel, 4)
  assert.ok(summary.concurrency.peakActive >= 2)
  assert.ok(summary.concurrency.peakActive <= 4)
  assert.ok(summary.concurrency.peakQueued >= 1)
  assert.equal(summary.concurrency.peakReservedBytes, expectedReservedBytes(book))
  assert.equal(summary.concurrency.diskBudgetBytes, DEFAULT_DISK_BUDGET)
}

function assertBatchReleased(status: CreationBatchStatusView): void {
  assert.equal(status.scheduler.active, 0)
  assert.equal(status.scheduler.queued, 0)
  assert.equal(status.scheduler.reservedBytes, 0)
  assert.equal(status.scheduler.waitingAdmissions, 0)
  assert.equal(status.workTempFiles, 0)
  assert.equal(status.scheduler.peakActive, 4)
  assert.ok((status.scheduler.completed ?? 0) >= 30)
}

export type BatchRunResult = {
  batch: CreationBatchView
  statusBefore: CreationBatchStatusView
  statusAfter: CreationBatchStatusView
  casDelta: Record<string, number>
  elapsedMs: number
}

export async function runThirtyBatch(
  env: QaLoadEnvironment,
  book: BookFixture,
  batchId: string,
  metrics: LoadMetrics,
  label: string,
): Promise<BatchRunResult> {
  const statusBefore = await batchStatusOf(env, book.bookId)
  const requestBody = batchRequestOf(book, batchId)
  const measured = await metrics.measure(label, () =>
    batchCreation(env.ctx, env.groups.cy, book.bookId, requestBody),
  )
  assert.equal(measured.value.status, 200, measured.value.text.slice(0, 500))
  const batch = batchOf(creationResponseBody(measured.value, 200))
  assertBatchItems(batch, book)
  assertBatchSummary(batch, book)
  const statusAfter = await batchStatusOf(env, book.bookId)
  assertBatchReleased(statusAfter)
  const delta = casDelta(statusAfter.cas, statusBefore.cas)
  assert.ok((delta.hits ?? 0) >= 12, `CAS 命中不足: ${JSON.stringify(delta)}`)
  assert.ok((delta.misses ?? 0) >= 1, `CAS 未命中不足: ${JSON.stringify(delta)}`)
  assert.ok((delta.writes ?? 0) >= 1, `CAS 写入不足: ${JSON.stringify(delta)}`)
  assert.ok((delta.bytes ?? 0) > 0, `CAS 写入字节为 0: ${JSON.stringify(delta)}`)
  return {
    batch,
    statusBefore,
    statusAfter,
    casDelta: delta,
    elapsedMs: measured.ms,
  }
}

type DepthJobView = {
  id: string
  status: string
  videoAvailable: boolean
  source: { assetId: string; versionId: string; sha256: string; mediaType: string }
  result: {
    frameCount: number
    trajectory: { keys: unknown[] }
    depthVideo: { bytes: number; sha256: string; frameCount: number }
  } | null
  writeback: { status: string; canvasVersion?: number } | null
  error: unknown
}

async function assertCanvasWritten(env: QaLoadEnvironment, canvas: CanvasFixture): Promise<void> {
  const response = await env.ctx.client.request(
    `/v1/workbench/workspaces/${env.groups.ic.workspaceId}/workbenches/ic/canvases/${canvas.id}`,
    { cookie: env.groups.ic.account.cookie },
  )
  assert.equal(response.status, 200, response.text.slice(0, 300))
  const view = (
    response.body as {
      canvas?: { version?: number; document?: { nodes?: unknown[]; edges?: unknown[]; media?: unknown[] } }
    }
  ).canvas
  assert.ok(view?.document)
  assert.equal(view.version, canvas.version + 1)
  assert.equal(view.document.nodes?.length, 3)
  assert.equal(view.document.edges?.length, 2)
  assert.equal(view.document.media?.length, 2)
}

export type DepthCaptureInput = {
  env: QaLoadEnvironment
  fixtures: QaLoadFixtures
  canvas: CanvasFixture
  video: UploadedAsset
  idempotencyKey: string
  metrics: LoadMetrics
  options?: { frameCount?: number; label?: string; download?: boolean }
}

export async function runDepthCapture(input: DepthCaptureInput): Promise<DepthResult> {
  const { env, fixtures, canvas, video, idempotencyKey, metrics, options = {} } = input
  const label = options.label ?? 'depth.submit'
  const frameCount = options.frameCount ?? 8
  const body = depthJobBody(video, canvas, { idempotencyKey, frameCount })
  const measured = await metrics.measure(label, () =>
    postDepth(env.ctx, env.groups.ic, fixtures.projectIc.id, body),
  )
  assert.equal(measured.value.status, 202, measured.value.text.slice(0, 500))
  const job = (measured.value.body as { job?: DepthJobView }).job
  assert.ok(job, '深度响应缺少 job')
  assert.equal(job.status, 'succeeded')
  assert.equal(job.error, null)
  assert.equal(job.videoAvailable, true)
  assert.equal(job.source.assetId, video.asset.id)
  assert.equal(job.source.versionId, video.version.versionId)
  assert.ok(job.result)
  assert.equal(job.result.frameCount, frameCount)
  assert.ok(job.result.trajectory.keys.length > 0)
  assert.equal(job.writeback?.status, 'written')
  assert.equal(job.writeback?.canvasVersion, canvas.version + 1)
  await assertCanvasWritten(env, canvas)
  let videoBytes: number | null = null
  let videoVerified = false
  if (options.download === true) {
    const downloaded = await metrics.measure(`${label}.video`, () =>
      postDepth(env.ctx, env.groups.ic, fixtures.projectIc.id, body, {
        suffix: `/${job.id}/video`,
        method: 'GET',
      }),
    )
    assert.equal(downloaded.value.status, 200, downloaded.value.text.slice(0, 200))
    const bytes = downloaded.value.bytes
    assert.equal(bytes.length, job.result.depthVideo.bytes)
    assert.equal(sha256Hex(bytes), job.result.depthVideo.sha256)
    videoBytes = bytes.length
    videoVerified = true
  }
  return {
    jobId: job.id,
    status: job.status,
    frameCount: job.result.frameCount,
    trajectoryKeys: job.result.trajectory.keys.length,
    writebackCanvasVersion: job.writeback?.canvasVersion ?? null,
    latencyMs: measured.ms,
    videoBytes,
    videoVerified,
  }
}
