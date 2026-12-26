import assert from 'node:assert/strict'
import { assertReleased, assertRescheduled } from './qa-load-recovery.mts'
import type { UploadedAsset } from './assets-http-flow.mts'
import { inspectPreviewCache } from './qa-load-cache.mts'
import {
  cancelExecution,
  activeReservationOf,
  cacheEntryForVideo,
  QUEUE_VIDEO_MS,
  executionsOfVideo,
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

async function checkWaveAQueueFull(wave: WaveContext, video: UploadedAsset) {
  const ensureV2 = await submitPreviewEnsure(wave, video)
  assert.equal(ensureV2.status, 503, `队满应考虑 503: ${ensureV2.status} ${ensureV2.text.slice(0, 300)}`)
  assert.equal((ensureV2.body as { code?: string }).code, 'PREVIEW_BUSY')
  const executionsBefore = await executionsOfVideo(wave.env, video)
  assert.equal(executionsBefore.length, 0, '排队满拒绝时不应创建执行记录')
  const cacheBefore = await cacheEntryForVideo(wave.env, video)
  assert.ok(cacheBefore, '排队满拒绝后应保留待定缓存条目')
  assert.equal(cacheBefore.state, 'pending')
  assert.equal(cacheBefore.executionId, undefined)
  return { ensureV2, cacheBefore, executionsBefore }
}

async function startWaveA(wave: WaveContext) {
  const { env, fixtures } = wave
  await env.restartPlatformApi({
    platformPolicy: JSON.stringify({
      providers: { 'media.transcode': { maxActive: 1, maxQueued: 1, queueTimeoutMs: 60000 } },
    }),
  })
  const videos = fixtures.platformQueueVideos
  const v0 = videos[0]!
  const v1 = videos[1]!
  const v2 = videos[2]!
  await ensurePending(wave, v0)
  const exec0 = await waitActiveExecution(wave, v0, 'Wave A v0 执行 active')
  assert.ok(exec0.queue.reservedTempDiskBytes > 0, 'active 队列项应预留临时盘')
  assert.ok(exec0.queue.reservedMemoryBytes > 0, 'active 队列项应预留内存')
  await ensurePending(wave, v1)
  const exec1 = await waitQueuedExecution(wave, v1, 'Wave A v1 排队')
  const busy = await checkWaveAQueueFull(wave, v2)
  return { v0, v1, v2, exec0, exec1, ...busy }
}

async function cancelWaveAQueue(wave: WaveContext, started: Awaited<ReturnType<typeof startWaveA>>) {
  const { env, metrics } = wave
  const { exec0, exec1 } = started
  const cancel0 = await metrics.timed('platform.cancel', () => cancelExecution(env, exec0.row.id))
  const cancelled0 = await waitQueueState(env, exec0.row.id, {
    executionStatus: 'cancelled',
    queueStatus: 'released',
  })
  assertReleased(cancelled0.queue)
  // 只回读原 execution，不能用再次提交或查询平台接口唤醒调度。
  const resumed = await waitQueueState(env, exec1.row.id, {
    executionStatus: 'running',
    queueStatus: 'active',
  })
  assertRescheduled(exec1.queue, resumed.queue)
  assert.equal(resumed.execution.idempotencyKey, exec1.row.idempotencyKey)
  assert.deepEqual(await activeReservationOf(env), {
    count: 1,
    memoryBytes: resumed.queue.reservedMemoryBytes,
    tempDiskBytes: resumed.queue.reservedTempDiskBytes,
  })
  const cancel1 = await metrics.timed('platform.cancel', () => cancelExecution(env, exec1.row.id))
  const cancelled1 = await waitQueueState(env, exec1.row.id, {
    executionStatus: 'cancelled',
    queueStatus: 'released',
  })
  assertReleased(cancelled1.queue)
  const workerAfterCancel1 = await waitWorkerClean(env, 'Wave A 两项取消后 worker 回收')
  assert.deepEqual(workerAfterCancel1.reservation, { count: 0, memoryBytes: 0, tempDiskBytes: 0 })
  return { cancel0, cancelled0, resumed, cancel1, cancelled1, workerAfterCancel1 }
}

async function completeWaveABatch(wave: WaveContext, video: UploadedAsset) {
  await ensurePending(wave, video)
  const exec2 = await waitSucceededExecution(wave, video, 'Wave A v2 完成')
  assertReleased(exec2.queue)
  const workerAfterV2 = await waitWorkerClean(wave.env, 'Wave A v2 完成后 worker 回收')
  const v2Ready = await readyPreview(wave, video)
  assert.notEqual(v2Ready.proxyVersionId, video.version.versionId)
  return { exec2, workerAfterV2, v2Ready }
}

async function cleanupWaveA(
  wave: WaveContext,
  started: Awaited<ReturnType<typeof startWaveA>>,
  completed: Awaited<ReturnType<typeof completeWaveABatch>>,
  previewCacheBaseline: number,
) {
  const cleanupV0 = await cleanupPendingEntry(wave, started.v0)
  const cleanupV1 = await cleanupPendingEntry(wave, started.v1)
  const cleanupV2 = await releaseAndCleanupReady(wave, started.v2, completed.v2Ready)
  const cacheAfter = await inspectPreviewCache(wave.env.dirs.previewCache)
  assert.equal(cacheAfter.invalid, 0)
  assert.equal(cacheAfter.files, previewCacheBaseline)
  assert.equal(cacheAfter.states.ready ?? 0, previewCacheBaseline)
  return { cleanup: { v0: cleanupV0, v1: cleanupV1, v2: cleanupV2 }, previewCache: cacheAfter }
}

export async function runWaveA(wave: WaveContext, previewCacheBaseline: number) {
  const started = await startWaveA(wave)
  const cancelled = await cancelWaveAQueue(wave, started)
  const completed = await completeWaveABatch(wave, started.v2)
  const cleaned = await cleanupWaveA(wave, started, completed, previewCacheBaseline)
  return {
    durationMs: QUEUE_VIDEO_MS[0],
    execution0: executionSummary(started.exec0.row),
    queue0: queueRowsSummary([started.exec0.queue]),
    execution1: executionSummary(started.exec1.row),
    queue1: queueRowsSummary([started.exec1.queue]),
    queueBusy: {
      status: started.ensureV2.status,
      code: 'PREVIEW_BUSY',
      executionsCreated: started.executionsBefore.length,
    },
    v2PendingCache: { state: started.cacheBefore.state, attempt: started.cacheBefore.attempt },
    cancel0: { ...cancelled.cancel0, status: cancelled.cancelled0.execution.status },
    cancelled0Queue: queueRowsSummary([cancelled.cancelled0.queue]),
    rescheduleObservation: {
      statusBefore: started.exec1.row.status,
      statusAfter: cancelled.resumed.execution.status,
      queueBefore: started.exec1.queue.status,
      queueAfter: cancelled.resumed.queue.status,
      activeQueue: cancelled.resumed.queue,
    },
    workerAfterCancel1: cancelled.workerAfterCancel1,
    cancel1: { ...cancelled.cancel1, status: cancelled.cancelled1.execution.status },
    cancelled1Queue: queueRowsSummary([cancelled.cancelled1.queue]),
    execution2: executionSummary(completed.exec2.row),
    queue2: queueRowsSummary([completed.exec2.queue]),
    workerAfterV2: completed.workerAfterV2,
    ready: completed.v2Ready,
    cleanup: cleaned.cleanup,
    previewCache: cleaned.previewCache,
  }
}
