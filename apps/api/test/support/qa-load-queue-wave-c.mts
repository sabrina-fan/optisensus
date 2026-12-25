import assert from 'node:assert/strict'
import { inspectPreviewCache, inspectWorkerCas } from './qa-load-cache.mts'
import { workspaceProcesses } from './qa-load-cleanup.mts'
import { namespacePrefix } from './qa-load-inspect.mts'
import {
  activeReservationOf,
  cacheEntryForVideo,
  reapExpired,
  sleep,
  waitQueueState,
  waitWorkerClean,
} from './qa-load-queue-shared.mts'
import {
  cleanupPendingEntry,
  ensurePending,
  executionSummary,
  queueRowsSummary,
  readStorageFacts,
  submitPreviewEnsure,
  waitActiveExecution,
  type WaveContext,
} from './qa-load-queue-platform-helpers.mts'

async function startWaveC(wave: WaveContext) {
  const { env, fixtures, metrics } = wave
  await env.restartPlatformApi({
    platformPolicy: JSON.stringify({
      providers: { 'media.transcode': { maxActive: 1, maxQueued: 1, timeoutMs: 150, queueTimeoutMs: 60000 } },
    }),
  })
  const v5 = fixtures.platformQueueVideos[5]!
  const storageBeforeC = await readStorageFacts(env)
  const countsBeforeC = await env.runtimeDb.counts(namespacePrefix(env))
  await ensurePending(wave, v5)
  const exec5 = await waitActiveExecution(wave, v5, 'Wave C v5 active')
  assert.equal(exec5.queue.timeoutMs, 150)
  assert.ok(exec5.queue.deadlineAt, '配置执行超时后 active 应有 deadlineAt')
  const executionDeadline = Date.parse(String(exec5.queue.deadlineAt))
  const waitUntilExecDeadline = executionDeadline + 80 - Date.now()
  if (waitUntilExecDeadline > 0) await sleep(waitUntilExecDeadline)
  const reapC = await metrics.timed('platform.reap', () => reapExpired(env))
  assert.ok(
    reapC.reaped.some((item) => item.executionId === exec5.row.id && item.reason === 'execution_timeout'),
    `reap 未回收执行超时项: ${JSON.stringify(reapC.reaped)}`,
  )
  const failedV5 = await waitQueueState(env, exec5.row.id, {
    executionStatus: 'failed',
    queueStatus: 'released',
  })
  assert.equal(failedV5.execution.errorCode, 'EXECUTION_TIMEOUT')
  assert.equal(failedV5.execution.errorRetryable, false)
  return { v5, exec5, storageBeforeC, countsBeforeC, reapC, failedV5 }
}

async function inspectWaveCReclaim(wave: WaveContext, started: Awaited<ReturnType<typeof startWaveC>>) {
  const { env } = wave
  const v5 = started.v5
  const immediate = {
    reservation: await activeReservationOf(env),
    processes: await workspaceProcesses(env.workspace),
    workerCas: await inspectWorkerCas(env.dirs.workerWork),
    storage: await readStorageFacts(env),
    counts: await env.runtimeDb.counts(namespacePrefix(env)),
    cache: await cacheEntryForVideo(env, v5),
  }
  const workerAfterReapC = await waitWorkerClean(env, 'Wave C v5 超时后 worker 回收', 20000)
  const afterAbortC = {
    storage: await readStorageFacts(env),
    counts: await env.runtimeDb.counts(namespacePrefix(env)),
    processes: await workspaceProcesses(env.workspace),
    workerCas: await inspectWorkerCas(env.dirs.workerWork),
    cache: await cacheEntryForVideo(env, v5),
  }
  const ensureV5Failed = await submitPreviewEnsure(wave, v5)
  assert.equal(ensureV5Failed.status, 502, ensureV5Failed.text.slice(0, 300))
  assert.equal((ensureV5Failed.body as { code?: string }).code, 'PREVIEW_TRANSCODE_FAILED')
  const v5CacheAfterFail = await cacheEntryForVideo(env, v5)
  assert.ok(v5CacheAfterFail)
  assert.equal(v5CacheAfterFail.state, 'pending')
  assert.equal(v5CacheAfterFail.attempt, 2)
  assert.equal(v5CacheAfterFail.executionId, undefined)
  return { immediate, workerAfterReapC, afterAbortC, ensureV5Failed, v5CacheAfterFail }
}

async function cleanupWaveC(
  wave: WaveContext,
  started: Awaited<ReturnType<typeof startWaveC>>,
  previewCacheBaseline: number,
) {
  const cleanupV5 = await cleanupPendingEntry(wave, started.v5)
  const cacheAfter = await inspectPreviewCache(wave.env.dirs.previewCache)
  assert.equal(cacheAfter.invalid, 0)
  assert.equal(cacheAfter.files, previewCacheBaseline)
  assert.equal(cacheAfter.states.ready ?? 0, previewCacheBaseline)
  return { cleanup: cleanupV5, previewCache: cacheAfter }
}

function immediatelyAfterReapDetails(
  immediate: Awaited<ReturnType<typeof inspectWaveCReclaim>>['immediate'],
) {
  return {
    reservation: immediate.reservation,
    processCount: immediate.processes.length,
    processes: immediate.processes,
    workerCas: immediate.workerCas,
    storage: immediate.storage,
    assetWrites: immediate.counts.assetWrites,
    cache: immediate.cache
      ? {
          state: immediate.cache.state,
          attempt: immediate.cache.attempt,
          executionIdPresent: immediate.cache.executionId !== undefined,
        }
      : null,
  }
}

function workerCleanupDetails(input: {
  started: Awaited<ReturnType<typeof startWaveC>>
  reclaim: Awaited<ReturnType<typeof inspectWaveCReclaim>>
}) {
  const { started, reclaim } = input
  return {
    waitedMs: reclaim.workerAfterReapC.waitedMs,
    workerCas: reclaim.afterAbortC.workerCas,
    processes: reclaim.afterAbortC.processes,
    reservation: reclaim.workerAfterReapC.reservation,
    storage: reclaim.afterAbortC.storage,
    assetWrites: reclaim.afterAbortC.counts.assetWrites,
    storageDeltaDuringTimeout: {
      files: reclaim.afterAbortC.storage.files - started.storageBeforeC.files,
      bytes: reclaim.afterAbortC.storage.bytes - started.storageBeforeC.bytes,
    },
    assetWritesDeltaDuringTimeout: reclaim.afterAbortC.counts.assetWrites - started.countsBeforeC.assetWrites,
  }
}

export async function runWaveC(wave: WaveContext, previewCacheBaseline: number) {
  const started = await startWaveC(wave)
  const reclaim = await inspectWaveCReclaim(wave, started)
  const cleaned = await cleanupWaveC(wave, started, previewCacheBaseline)
  return {
    durationMs: 240,
    execution5: executionSummary(started.exec5.row),
    queue5: queueRowsSummary([started.exec5.queue]),
    reap: started.reapC,
    failedV5: executionSummary(started.failedV5.execution),
    failedV5Queue: queueRowsSummary([started.failedV5.queue]),
    immediatelyAfterReap: immediatelyAfterReapDetails(reclaim.immediate),
    workerCleanup: workerCleanupDetails({ started, reclaim }),
    ensureAfterTimeout: {
      status: reclaim.ensureV5Failed.status,
      code: 'PREVIEW_TRANSCODE_FAILED',
    },
    cacheAfterFail: {
      state: reclaim.v5CacheAfterFail.state,
      attempt: reclaim.v5CacheAfterFail.attempt,
      executionIdPresent: reclaim.v5CacheAfterFail.executionId !== undefined,
    },
    cleanup: cleaned.cleanup,
    previewCache: cleaned.previewCache,
  }
}
