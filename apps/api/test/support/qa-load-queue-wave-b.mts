import assert from 'node:assert/strict'
import { assertReleased } from './qa-load-recovery.mts'
import { inspectPreviewCache } from './qa-load-cache.mts'
import {
  cacheEntryForVideo,
  QUEUE_VIDEO_MS,
  cancelExecution,
  executionById,
  executionsOfVideo,
  queueRowById,
  reapExpired,
  waitFor,
  waitQueueState,
  waitWorkerClean,
} from './qa-load-queue-shared.mts'
import {
  cleanupPendingEntry,
  ensurePending,
  executionSummary,
  queueRowsSummary,
  readyPreview,
  releaseAndCleanupReady,
  submitPreviewEnsure,
  waitActiveExecution,
  waitQueuedExecution,
  waitSucceededExecution,
  type WaveContext,
} from './qa-load-queue-platform-helpers.mts'

async function startWaveB(wave: WaveContext) {
  const { env, fixtures, metrics } = wave
  await env.restartPlatformApi({
    platformPolicy: JSON.stringify({
      providers: { 'media.transcode': { maxActive: 1, maxQueued: 1, queueTimeoutMs: 300 } },
    }),
  })
  const videos = fixtures.platformQueueVideos
  const v3 = videos[3]!
  const v4 = videos[4]!
  await ensurePending(wave, v3)
  const exec3 = await waitActiveExecution(wave, v3, 'Wave B v3 active')
  assert.equal(exec3.queue.deadlineAt, null, '未配置执行超时时 active deadline 应为空')
  await ensurePending(wave, v4)
  const exec4 = await waitQueuedExecution(wave, v4, 'Wave B v4 排队')
  assert.ok(exec4.queue.queueDeadlineAt, '排队项应有 queueDeadlineAt')
  const queueDeadline = Date.parse(String(exec4.queue.queueDeadlineAt))
  assert.ok(Number.isFinite(queueDeadline))
  await waitFor(
    'Wave B 原排队项到期',
    async () => {
      const current = await queueRowById(env, exec4.row.id)
      assert.equal(current?.status, 'queued')
      assert.equal(current?.queueDeadlineAt, exec4.queue.queueDeadlineAt)
      return Date.now() >= queueDeadline
    },
    10000,
    10,
  )
  const reapB = await metrics.timed('platform.reap', () => reapExpired(env))
  assert.ok(
    reapB.reaped.some((item) => item.executionId === exec4.row.id && item.reason === 'queue_timeout'),
    `reap 未回收排队超时项: ${JSON.stringify(reapB.reaped)}`,
  )
  const failedV4 = await waitQueueState(env, exec4.row.id, {
    executionStatus: 'failed',
    queueStatus: 'released',
  })
  assertReleased(failedV4.queue)
  assert.equal(failedV4.queue.startedAt, null)
  assert.equal(failedV4.execution.errorCode, 'QUEUE_TIMEOUT')
  assert.equal(failedV4.execution.errorRetryable, false)
  return { v3, v4, exec3, exec4, reapB, failedV4 }
}

async function verifyWaveBFailedRetry(wave: WaveContext, started: Awaited<ReturnType<typeof startWaveB>>) {
  const v3StillRunning = await executionById(wave.env, started.exec3.row.id)
  assert.equal(v3StillRunning?.status, 'running')
  const ensureV4Failed = await submitPreviewEnsure(wave, started.v4)
  assert.equal(ensureV4Failed.status, 502, ensureV4Failed.text.slice(0, 300))
  assert.equal((ensureV4Failed.body as { code?: string }).code, 'PREVIEW_TRANSCODE_FAILED')
  const v4CacheAfterFail = await cacheEntryForVideo(wave.env, started.v4)
  assert.ok(v4CacheAfterFail)
  assert.equal(v4CacheAfterFail.state, 'pending')
  assert.equal(v4CacheAfterFail.attempt, 2)
  assert.equal(v4CacheAfterFail.executionId, undefined)
  return { v3StillRunning, ensureV4Failed, v4CacheAfterFail }
}

async function cancelAndRetryWaveB(wave: WaveContext, started: Awaited<ReturnType<typeof startWaveB>>) {
  const { env, metrics } = wave
  const cancel3 = await metrics.timed('platform.cancel', () => cancelExecution(env, started.exec3.row.id))
  const cancelled3 = await waitQueueState(env, started.exec3.row.id, {
    executionStatus: 'cancelled',
    queueStatus: 'released',
  })
  const workerAfterCancel3 = await waitWorkerClean(env, 'Wave B v3 取消后 worker 回收')
  const ensureV4Again = await ensurePending(wave, started.v4)
  const v4Success = await waitSucceededExecution(wave, started.v4, 'Wave B v4 重试成功')
  const workerAfterV4 = await waitWorkerClean(env, 'Wave B v4 完成后 worker 回收')
  const v4Ready = await readyPreview(wave, started.v4)
  const v4Executions = await executionsOfVideo(env, started.v4)
  assert.equal(v4Executions.length, 2)
  assert.notEqual(v4Executions[0]?.idempotencyKey, v4Executions[1]?.idempotencyKey)
  return {
    cancel3,
    cancelled3,
    workerAfterCancel3,
    ensureV4Again,
    v4Success,
    workerAfterV4,
    v4Ready,
    v4Executions,
  }
}

async function cleanupWaveB(
  wave: WaveContext,
  started: Awaited<ReturnType<typeof startWaveB>>,
  retried: Awaited<ReturnType<typeof cancelAndRetryWaveB>>,
  previewCacheBaseline: number,
) {
  const cleanupV3 = await cleanupPendingEntry(wave, started.v3)
  const cleanupV4 = await releaseAndCleanupReady(wave, started.v4, retried.v4Ready)
  const cacheAfter = await inspectPreviewCache(wave.env.dirs.previewCache)
  assert.equal(cacheAfter.invalid, 0)
  assert.equal(cacheAfter.files, previewCacheBaseline)
  assert.equal(cacheAfter.states.ready ?? 0, previewCacheBaseline)
  return { cleanup: { v3: cleanupV3, v4: cleanupV4 }, previewCache: cacheAfter }
}

export async function runWaveB(wave: WaveContext, previewCacheBaseline: number) {
  const started = await startWaveB(wave)
  const failedRetry = await verifyWaveBFailedRetry(wave, started)
  const retried = await cancelAndRetryWaveB(wave, started)
  const cleaned = await cleanupWaveB(wave, started, retried, previewCacheBaseline)
  return {
    v3DurationMs: QUEUE_VIDEO_MS[3],
    v4DurationMs: QUEUE_VIDEO_MS[4],
    execution3: executionSummary(started.exec3.row),
    queue3: queueRowsSummary([started.exec3.queue]),
    execution4: executionSummary(started.exec4.row),
    queue4: queueRowsSummary([started.exec4.queue]),
    reap: started.reapB,
    failedV4: executionSummary(started.failedV4.execution),
    failedV4Queue: queueRowsSummary([started.failedV4.queue]),
    v4StillPendingForV3: failedRetry.v3StillRunning?.status,
    v4FailureEnsure: {
      status: failedRetry.ensureV4Failed.status,
      code: 'PREVIEW_TRANSCODE_FAILED',
    },
    v4CacheAfterFail: {
      state: failedRetry.v4CacheAfterFail.state,
      attempt: failedRetry.v4CacheAfterFail.attempt,
      executionIdPresent: failedRetry.v4CacheAfterFail.executionId !== undefined,
    },
    cancel3: { ...retried.cancel3, status: retried.cancelled3.execution.status },
    workerAfterCancel3: retried.workerAfterCancel3,
    v4RetrySubmit: { status: retried.ensureV4Again.status },
    execution4Retry: executionSummary(retried.v4Success.row),
    queue4Retry: queueRowsSummary([retried.v4Success.queue]),
    workerAfterV4: retried.workerAfterV4,
    v4Executions: retried.v4Executions.map(executionSummary),
    ready: retried.v4Ready,
    cleanup: cleaned.cleanup,
    previewCache: cleaned.previewCache,
  }
}
