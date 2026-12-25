import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import type { QaLoadFixtures } from './qa-load-fixtures.mts'
import type { LoadMetrics } from './qa-load-metrics.mts'
import { activeReservationOf, SLOW_VIDEO_DURATIONS, waitWorkerClean } from './qa-load-queue-shared.mts'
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
): Promise<Record<string, unknown>> {
  assert.equal(fixtures.platformQueueVideos.length, SLOW_VIDEO_DURATIONS.length)
  const wave = { env, fixtures, qctx, metrics }
  const waveA = await runWaveA(wave, previewCacheBaseline)
  const waveB = await runWaveB(wave, previewCacheBaseline)
  const waveC = await runWaveC(wave, previewCacheBaseline)
  const waveD = await runWaveD(wave, previewCacheBaseline)
  const finalReservation = await activeReservationOf(env)
  assert.equal(finalReservation.count, 0)
  const finalWorker = await waitWorkerClean(env, '平台队列全部结束后 worker 回收')
  return {
    waveA,
    waveB,
    waveC,
    waveD,
    final: { reservation: finalReservation, worker: finalWorker },
  }
}
