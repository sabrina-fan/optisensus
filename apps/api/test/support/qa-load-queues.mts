import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import type { FlowContext } from './identity-http-fixtures.mts'
import { inspectBusinessCas, inspectPreviewCache, inspectWorkerCas } from './qa-load-cache.mts'
import { workspaceProcesses } from './qa-load-cleanup.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import type { QaLoadFixtures } from './qa-load-fixtures.mts'
import {
  capturePlatformSnapshot,
  namespacePrefix,
  summarizePlatformPhase,
  type PlatformPhaseSummary,
} from './qa-load-inspect.mts'
import {
  LoadMetrics,
  startDiskSampler,
  startMemorySampler,
  type DiskPeak,
  type LatencySummary,
  type MemoryPeak,
} from './qa-load-metrics.mts'
import type { ProviderProxyStats } from './qa-load-provider-proxy.mts'
import { runBookQuotaScenario } from './qa-load-queue-book.mts'
import { runDepthQueueScenario } from './qa-load-queue-depth.mts'
import { runExecutorScenario } from './qa-load-queue-executor.mts'
import { runPlatformQueueWaves } from './qa-load-queue-platform.mts'
import { runPreviewLeaseScenario } from './qa-load-queue-preview.mts'
import { activeReservationOf, ctxWithBase, EXTRA_ENV } from './qa-load-queue-shared.mts'
import { diskRootsOf, type PhaseMeasurement } from './qa-load-scenarios.mts'

async function collectQueueDetails(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
  qctx: FlowContext,
  metrics: LoadMetrics,
  previewCacheBaseline: number,
): Promise<Record<string, unknown>> {
  const executor = await runExecutorScenario(env, metrics)
  const previewLease = await runPreviewLeaseScenario(env, fixtures, metrics, previewCacheBaseline)
  const bookQuota = await runBookQuotaScenario(env, qctx, fixtures, metrics)
  const depth = await runDepthQueueScenario(env, qctx, fixtures, metrics)
  const platform = await runPlatformQueueWaves(env, fixtures, qctx, metrics, previewCacheBaseline)
  const previewCache = await inspectPreviewCache(env.dirs.previewCache)
  assert.equal(previewCache.invalid, 0)
  assert.equal(previewCache.files, previewCacheBaseline)
  assert.equal(previewCache.states.ready ?? 0, previewCacheBaseline)
  const workerCas = await inspectWorkerCas(env.dirs.workerWork)
  assert.equal(workerCas.tmpFiles, 0)
  assert.equal(workerCas.workEntries, 0)
  assert.equal(workerCas.layoutValid, true)
  const businessCas = await inspectBusinessCas(env.dirs.cas)
  assert.equal(businessCas.tmpFiles, 0)
  assert.equal(businessCas.layoutValid, true)
  const processes = await workspaceProcesses(env.workspace)
  assert.equal(processes.length, 0, `队列场景后仍有工作区进程: ${JSON.stringify(processes)}`)
  const reservation = await activeReservationOf(env)
  assert.equal(reservation.count, 0)
  const holds = await env.runtimeDb.counts(namespacePrefix(env))
  return {
    executor,
    previewLease,
    bookQuota,
    depth,
    platform,
    final: {
      previewCache,
      workerCas,
      businessCas,
      processes,
      reservation,
      holdsActive: holds.holdsActive,
      holdsReleased: holds.holdsReleased,
    },
  }
}

export async function runQueueScenarios(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
): Promise<PhaseMeasurement> {
  const extra = await env.startExtraBusinessApi(EXTRA_ENV, 'businessQueueExtra')
  const qctx = ctxWithBase(env, extra.base)
  env.provider.resetStats()
  const metrics = new LoadMetrics()
  const startedAt = performance.now()
  const previewCacheBaseline = (await inspectPreviewCache(env.dirs.previewCache)).files
  const multi = startMemorySampler(() => env.pids())
  const disk = startDiskSampler(diskRootsOf(env))
  const platformBefore = await capturePlatformSnapshot(env)
  try {
    const details = await collectQueueDetails(env, fixtures, qctx, metrics, previewCacheBaseline)
    const memory: MemoryPeak = await multi.stop()
    const diskPeak: DiskPeak = await disk.stop()
    const platformAfter = await capturePlatformSnapshot(env)
    const platform: PlatformPhaseSummary = summarizePlatformPhase(platformBefore, platformAfter)
    const provider: ProviderProxyStats = env.provider.stats()
    const latency: Record<string, LatencySummary> = metrics.summary()
    return {
      name: 'queues',
      elapsedMs: performance.now() - startedAt,
      latency,
      memory,
      disk: diskPeak,
      provider,
      platform,
      details,
    }
  } catch (error) {
    await multi.stop().catch(() => undefined)
    await disk.stop().catch(() => undefined)
    throw error
  } finally {
    await env.stopService('businessQueueExtra').catch(() => undefined)
  }
}
