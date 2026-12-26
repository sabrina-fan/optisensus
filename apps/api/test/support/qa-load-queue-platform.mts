import { namespacePrefix } from './qa-load-inspect.mts'
import { queueReservationPeak } from './qa-load-metrics.mts'
import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import type { QaLoadFixtures } from './qa-load-fixtures.mts'
import type { LoadMetrics } from './qa-load-metrics.mts'
import { activeReservationOf, QUEUE_VIDEO_MS, waitWorkerClean } from './qa-load-queue-shared.mts'
import { runWaveA } from './qa-load-queue-wave-a.mts'
import { runWaveB } from './qa-load-queue-wave-b.mts'
import { runWaveC } from './qa-load-queue-wave-c.mts'
import { runWaveD } from './qa-load-queue-wave-d.mts'

export async function runPlatformQueueWaves(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
  qctx: FlowContext,
  metrics: LoadMetrics,
  previewCacheBaseline: number,
) {
  assert.equal(fixtures.platformQueueVideos.length, QUEUE_VIDEO_MS.length)
  const wave = { env, fixtures, qctx, metrics }
  const prefix = namespacePrefix(env)
  const before = new Set((await env.runtimeDb.queueRows(prefix)).map((row) => row.executionId))
  const waveA = await runWaveA(wave, previewCacheBaseline)
  const waveB = await runWaveB(wave, previewCacheBaseline)
  const waveC = await runWaveC(wave, previewCacheBaseline)
  // 仅 A–C 显式配置单路转码，D 恢复默认策略。
  const limited = (await env.runtimeDb.queueRows(prefix)).filter((row) => !before.has(row.executionId))
  const waveD = await runWaveD(wave, previewCacheBaseline)
  const finalReservation = await activeReservationOf(env)
  assert.equal(finalReservation.count, 0)
  const finalWorker = await waitWorkerClean(env, '平台队列全部结束后 worker 回收')
  return {
    limitedPeak: queueReservationPeak(limited).peakConcurrentActive,
    waveA,
    waveB,
    waveC,
    waveD,
    final: { reservation: finalReservation, worker: finalWorker },
  }
}
