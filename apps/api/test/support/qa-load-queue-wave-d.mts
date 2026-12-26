import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { namespacePrefix } from './qa-load-inspect.mts'
import { inspectPreviewCache } from './qa-load-cache.mts'
import {
  cacheEntryForVideo,
  QUEUE_VIDEO_MS,
  executionsOfVideo,
  previewRequestFor,
  queueRowById,
  round,
  waitWorkerClean,
} from './qa-load-queue-shared.mts'
import { cleanupPendingEntry, executionSummary, type WaveContext } from './qa-load-queue-platform-helpers.mts'
import { ensurePreview } from './preview-http-flow.mts'

async function attemptWaveD(wave: WaveContext) {
  const { env, fixtures } = wave
  // 240s 合成视频探测约 1.9s、转码约 5.9s；4s 截止时间避免探测超时而稳定命中转码超时。
  await env.restartPlatformApi({ executionTimeoutMs: '4000' })
  const v6 = fixtures.platformQueueVideos[6]!
  const ensureV6Started = performance.now()
  const v6Response = await ensurePreview(env.ctx, previewRequestFor(env, fixtures, v6))
  const ensureV6Ms = performance.now() - ensureV6Started
  assert.equal(v6Response.status, 502, `预期 502，实际 ${v6Response.status} ${v6Response.text.slice(0, 300)}`)
  assert.equal((v6Response.body as { code?: string }).code, 'PREVIEW_TRANSCODE_FAILED')
  const v6Executions = await executionsOfVideo(env, v6)
  assert.equal(v6Executions.length, 2, `重试耗尽后应恰好 2 次执行，实际 ${v6Executions.length}`)
  assert.ok(v6Executions.every((row) => row.status === 'failed'))
  assert.ok(v6Executions.every((row) => row.errorCode === 'EXECUTION_TIMEOUT'))
  assert.ok(v6Executions.every((row) => row.errorRetryable === true))
  assert.equal(new Set(v6Executions.map((row) => row.idempotencyKey)).size, 2)
  assert.equal(new Set(v6Executions.map((row) => row.id)).size, 2)
  for (const row of v6Executions) {
    const queue = await queueRowById(env, row.id)
    assert.equal(queue?.status, 'released')
    assert.equal(queue?.reservedTempDiskBytes, 0)
    assert.equal(queue?.reservedMemoryBytes, 0)
  }
  return { v6, ensureV6Ms, v6Response, v6Executions }
}

async function finishWaveD(
  wave: WaveContext,
  attempted: Awaited<ReturnType<typeof attemptWaveD>>,
  previewCacheBaseline: number,
) {
  const { env } = wave
  const workerAfterV6 = await waitWorkerClean(env, 'Wave D v6 超时后 worker 回收')
  const v6Cache = await cacheEntryForVideo(env, attempted.v6)
  assert.ok(v6Cache)
  assert.equal(v6Cache.state, 'pending')
  assert.equal(v6Cache.attempt, 3)
  assert.equal(v6Cache.executionId, undefined)
  const cleanupV6 = await cleanupPendingEntry(wave, attempted.v6)
  const cacheAfter = await inspectPreviewCache(env.dirs.previewCache)
  assert.equal(cacheAfter.invalid, 0)
  assert.equal(cacheAfter.files, previewCacheBaseline)
  assert.equal(cacheAfter.states.ready ?? 0, previewCacheBaseline)
  const snapshot = await env.runtimeDb.queueRows(namespacePrefix(env))
  const queueStates = attempted.v6Executions.map(({ id }) => snapshot.find((row) => row.executionId === id))
  return { workerAfterV6, v6Cache, cleanupV6, cacheAfter, queueStates }
}

export async function runWaveD(wave: WaveContext, previewCacheBaseline: number) {
  const attempted = await attemptWaveD(wave)
  const finished = await finishWaveD(wave, attempted, previewCacheBaseline)
  return {
    durationMs: QUEUE_VIDEO_MS[6],
    ensureMs: round(attempted.ensureV6Ms),
    status: attempted.v6Response.status,
    code: 'PREVIEW_TRANSCODE_FAILED',
    executions: attempted.v6Executions.map(executionSummary),
    queueStates: finished.queueStates,
    workerAfterV6: finished.workerAfterV6,
    cacheAfterFail: {
      state: finished.v6Cache.state,
      attempt: finished.v6Cache.attempt,
      executionIdPresent: finished.v6Cache.executionId !== undefined,
    },
    cleanup: finished.cleanupV6,
    previewCache: finished.cacheAfter,
  }
}
