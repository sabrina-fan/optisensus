import assert from 'node:assert/strict'
import { sha256Hex } from './assets-http-flow.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { walkFiles } from './qa-load-cache.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import type { QaLoadFixtures } from './qa-load-fixtures.mts'
import type { LoadMetrics } from './qa-load-metrics.mts'
import {
  assertPendingResponse,
  cacheEntryForVideo,
  executionById,
  executionsOfVideo,
  previewRequestFor,
  queueRowById,
  waitFor,
  type PreviewCacheEntryView,
} from './qa-load-queue-shared.mts'
import { cleanupPreview, ensurePreview, releaseLease } from './preview-http-flow.mts'
import type { UploadedAsset } from './assets-http-flow.mts'
import type {
  RuntimeExecutionRow,
  RuntimeQueueRow,
} from '../../../../infrastructure/database/support/qa-load-runtime-db.mts'

export type WaveContext = {
  env: QaLoadEnvironment
  fixtures: QaLoadFixtures
  qctx: FlowContext
  metrics: LoadMetrics
}

export type ExecutionWaiting = { row: RuntimeExecutionRow; queue: RuntimeQueueRow }

export async function submitPreviewEnsure(wave: WaveContext, video: UploadedAsset): Promise<ApiResponse> {
  return wave.metrics.timed('platform.preview.ensure', () =>
    ensurePreview(wave.qctx, previewRequestFor(wave.env, wave.fixtures, video)),
  )
}

export async function ensurePending(wave: WaveContext, video: UploadedAsset): Promise<ApiResponse> {
  const response = await submitPreviewEnsure(wave, video)
  assertPendingResponse(response, 202)
  return response
}

export async function waitActiveExecution(
  wave: WaveContext,
  video: UploadedAsset,
  description: string,
): Promise<ExecutionWaiting> {
  return waitFor(
    description,
    async () => {
      const rows = await executionsOfVideo(wave.env, video)
      const row = rows[0]
      if (row === undefined) return undefined
      const queue = await queueRowById(wave.env, row.id)
      if (queue?.status !== 'active' || row.status !== 'running') return undefined
      return { row, queue }
    },
    15000,
    60,
  )
}

export async function waitQueuedExecution(
  wave: WaveContext,
  video: UploadedAsset,
  description: string,
): Promise<ExecutionWaiting> {
  return waitFor(
    description,
    async () => {
      const rows = await executionsOfVideo(wave.env, video)
      const row = rows[0]
      if (row === undefined) return undefined
      const queue = await queueRowById(wave.env, row.id)
      if (queue?.status !== 'queued') return undefined
      return { row, queue }
    },
    10000,
    60,
  )
}

export async function waitSucceededExecution(
  wave: WaveContext,
  video: UploadedAsset,
  description: string,
): Promise<ExecutionWaiting> {
  return waitFor(
    description,
    async () => {
      const rows = await executionsOfVideo(wave.env, video)
      const row = rows.find((entry) => entry.status === 'succeeded')
      if (row === undefined) return undefined
      const queue = await queueRowById(wave.env, row.id)
      if (queue?.status !== 'released') return undefined
      return { row, queue }
    },
    30000,
    100,
  )
}

export async function readStorageFacts(env: QaLoadEnvironment) {
  const files = await walkFiles(env.dirs.storage)
  return {
    files: files.length,
    bytes: files.reduce((sum, file) => sum + file.size, 0),
  }
}

export async function previewReadyOf(response: ApiResponse, status = 200) {
  assert.equal(response.status, status, `预览响应异常: ${response.status} ${response.text.slice(0, 300)}`)
  const preview = (response.body as { preview?: Record<string, unknown> }).preview
  assert.ok(preview, '响应缺少 preview')
  assert.equal(preview.state, 'ready')
  const proxy = preview.proxy as { versionId: string; sha256: string; byteSize: number }
  const playback = preview.playback as { url: string }
  const lease = preview.lease as { id: string; expiresAt: string } | null
  assert.ok(proxy && playback && lease)
  const fetched = await fetch(playback.url)
  assert.equal(fetched.status, 200)
  const bytes = Buffer.from(await fetched.arrayBuffer())
  assert.equal(bytes.length, proxy.byteSize)
  assert.equal(sha256Hex(bytes), proxy.sha256)
  return {
    proxyVersionId: proxy.versionId,
    proxySha256: proxy.sha256,
    proxyByteSize: proxy.byteSize,
    leaseId: lease.id,
    leaseExpiresAt: lease.expiresAt,
    cacheHit: Boolean((preview.cache as { hit?: boolean }).hit),
    playbackVerified: true,
  }
}

export async function readyPreview(wave: WaveContext, video: UploadedAsset) {
  const response = await submitPreviewEnsure(wave, video)
  return previewReadyOf(response, 200)
}

export async function cleanupPendingEntry(
  wave: WaveContext,
  video: UploadedAsset,
): Promise<Record<string, unknown>> {
  const request = previewRequestFor(wave.env, wave.fixtures, video)
  const response = await wave.metrics.timed('queue.preview.cleanup', () =>
    cleanupPreview(wave.env.ctx, request),
  )
  assert.equal(response.status, 200, `清理待定预览失败: ${response.status} ${response.text.slice(0, 300)}`)
  const cleanup = (response.body as { cleanup: Record<string, unknown> }).cleanup
  assert.equal(cleanup.outcome, 'removed')
  return cleanup
}

export async function releaseAndCleanupReady(
  wave: WaveContext,
  video: UploadedAsset,
  ready: { leaseId: string; proxyVersionId: string },
): Promise<Record<string, unknown>> {
  const request = previewRequestFor(wave.env, wave.fixtures, video)
  const releaseV4 = await releaseLease(wave.env.ctx, request, { leaseId: ready.leaseId })
  assert.equal(releaseV4.status, 200, releaseV4.text.slice(0, 200))
  const cleanupResponse = (await cleanupPreview(wave.env.ctx, request)).body as {
    cleanup: Record<string, unknown>
  }
  assert.equal(cleanupResponse.cleanup.outcome, 'removed')
  assert.equal(cleanupResponse.cleanup.proxyVersionId, ready.proxyVersionId)
  return cleanupResponse.cleanup
}

export function queueRowsSummary(rows: RuntimeQueueRow[]): RuntimeQueueRow[] {
  return rows
}

export function executionSummary(row: RuntimeExecutionRow) {
  return {
    id: row.id,
    status: row.status,
    errorCode: row.errorCode,
    errorRetryable: row.errorRetryable,
    cancelRequested: row.cancelRequested,
    idempotencyKey: row.idempotencyKey,
    terminalAt: row.terminalAt,
  }
}

export async function executionStatusOf(env: QaLoadEnvironment, executionId: string) {
  return executionById(env, executionId)
}

export async function cacheOfVideo(
  env: QaLoadEnvironment,
  video: UploadedAsset,
): Promise<PreviewCacheEntryView | undefined> {
  return cacheEntryForVideo(env, video)
}
