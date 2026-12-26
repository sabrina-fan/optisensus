import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { assertImmediateReclaim, assertReleased } from './qa-load-recovery.mts'
import { inspectPreviewCache, inspectWorkerCas } from './qa-load-cache.mts'
import { workspaceProcesses } from './qa-load-cleanup.mts'
import { namespacePrefix } from './qa-load-inspect.mts'
import {
  activeReservationOf,
  cacheEntryForVideo,
  QUEUE_VIDEO_MS,
  reapExpired,
  executionById,
  queueRowById,
  waitFor,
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
  assert.ok(exec5.queue.reservedMemoryBytes > 0 && exec5.queue.reservedTempDiskBytes > 0)
  const deadline = Date.parse(exec5.queue.deadlineAt)
  assert.ok(Number.isFinite(deadline))
  const beforeReap = await waitFor('Wave C 到期且媒体进程正在运行', async () => {
    if (Date.now() < deadline) return undefined
    const processes = await workspaceProcesses(env.workspace)
    return processes.some(({ executable }) => /^(ffmpeg|ffprobe)$/u.test(executable)) ? processes : undefined
  })
  const reapC = await metrics.timed('platform.reap', () => reapExpired(env))
  assert.ok(
    reapC.reaped.some((item) => item.executionId === exec5.row.id && item.reason === 'execution_timeout'),
    `reap 未回收执行超时项: ${JSON.stringify(reapC.reaped)}`,
  )
  // 在任何状态轮询、缓存摘要计算或后续 ensure 之前截取第一份现场。
  const [processes, entries, reservation, workerCas] = await Promise.all([
    workspaceProcesses(env.workspace),
    readdir(env.dirs.workerWork),
    activeReservationOf(env),
    inspectWorkerCas(env.dirs.workerWork),
  ])
  // 回收现场共用一个 PostgreSQL 连接，后续状态查询依次执行。
  const execution = await executionById(env, exec5.row.id)
  const queue = await queueRowById(env, exec5.row.id)
  const workEntries = entries.filter((name) => name !== '.platform-cas-cache').length
  assertImmediateReclaim({ reservation, processes, workEntries, tmpFiles: workerCas.tmpFiles })
  assert.equal(workerCas.workEntries, 0)
  assert.ok(execution && queue)
  assert.equal(execution.status, 'failed')
  assert.equal(execution.errorCode, 'EXECUTION_TIMEOUT')
  assert.equal(execution.errorRetryable, false)
  assertReleased(queue)
  const immediate = {
    reservation,
    processes,
    workerCas,
    storage: await readStorageFacts(env),
    counts: await env.runtimeDb.counts(namespacePrefix(env)),
    cache: await cacheEntryForVideo(env, v5),
  }
  assert.deepEqual(immediate.storage, storageBeforeC, '超时任务不应写入代理文件')
  return { v5, exec5, countsBeforeC, beforeReap, reapC, failedV5: { execution, queue }, immediate }
}

async function inspectWaveCReclaim(wave: WaveContext, v5: Awaited<ReturnType<typeof startWaveC>>['v5']) {
  const { env } = wave
  const ensureV5Failed = await submitPreviewEnsure(wave, v5)
  assert.equal(ensureV5Failed.status, 502, ensureV5Failed.text.slice(0, 300))
  assert.equal((ensureV5Failed.body as { code?: string }).code, 'PREVIEW_TRANSCODE_FAILED')
  const v5CacheAfterFail = await cacheEntryForVideo(env, v5)
  assert.ok(v5CacheAfterFail)
  assert.equal(v5CacheAfterFail.state, 'pending')
  assert.equal(v5CacheAfterFail.attempt, 2)
  assert.equal(v5CacheAfterFail.executionId, undefined)
  return { ensureV5Failed, v5CacheAfterFail }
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

function immediatelyAfterReapDetails(immediate: Awaited<ReturnType<typeof startWaveC>>['immediate']) {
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

export async function runWaveC(wave: WaveContext, previewCacheBaseline: number) {
  const started = await startWaveC(wave)
  const reclaim = await inspectWaveCReclaim(wave, started.v5)
  const cleaned = await cleanupWaveC(wave, started, previewCacheBaseline)
  return {
    durationMs: QUEUE_VIDEO_MS[5],
    execution5: executionSummary(started.exec5.row),
    queue5: queueRowsSummary([started.exec5.queue]),
    reap: started.reapC,
    failedV5: executionSummary(started.failedV5.execution),
    failedV5Queue: queueRowsSummary([started.failedV5.queue]),
    processesBeforeReap: started.beforeReap,
    immediatelyAfterReap: immediatelyAfterReapDetails(started.immediate),
    assetWritesDeltaDuringTimeout: started.immediate.counts.assetWrites - started.countsBeforeC.assetWrites,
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
