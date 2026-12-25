import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import type { QaLoadFixtures } from './qa-load-fixtures.mts'
import { inspectBusinessCas, inspectPreviewCache, inspectWorkerCas } from './qa-load-cache.mts'
import { startStatusPoller, withPoller } from './qa-load-status-poller.mts'
import {
  capturePlatformSnapshot,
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
import {
  ensurePreviewFor,
  mapPreviewOnce,
  runDepthCapture,
  runThirtyBatch,
  uploadSyntheticAsset,
} from './qa-load-workloads.mts'

export type PhaseMeasurement = {
  name: string
  elapsedMs: number
  latency: Record<string, LatencySummary>
  memory: MemoryPeak
  disk: DiskPeak
  provider: ProviderProxyStats
  platform: PlatformPhaseSummary
  details: Record<string, unknown>
}

type SamplerPeaks = { memory: MemoryPeak; disk: DiskPeak }

async function withSamplers<T>(
  env: QaLoadEnvironment,
  task: () => Promise<T>,
): Promise<{ value: T; peaks: SamplerPeaks }> {
  const memory = startMemorySampler(env.pids())
  const disk = startDiskSampler(diskRootsOf(env))
  try {
    const value = await task()
    return { value, peaks: { memory: await memory.stop(), disk: await disk.stop() } }
  } catch (error) {
    await memory.stop().catch(() => undefined)
    await disk.stop().catch(() => undefined)
    throw error
  }
}

export function diskRootsOf(env: QaLoadEnvironment): Record<string, string> {
  return {
    'cos-storage': env.dirs.storage,
    'runtime-tmp': env.dirs.runtimeTmp,
    'worker-work': env.dirs.workerWork,
    'business-cas': env.dirs.cas,
    'business-work': env.dirs.work,
    'preview-cache': env.dirs.previewCache,
    'business-tmp': env.dirs.businessTmp,
  }
}

function phaseMeasurement(input: {
  name: string
  startedAt: number
  metrics: LoadMetrics
  peaks: SamplerPeaks
  provider: ProviderProxyStats
  platform: PlatformPhaseSummary
  details: Record<string, unknown>
}): PhaseMeasurement {
  return {
    name: input.name,
    elapsedMs: performance.now() - input.startedAt,
    latency: input.metrics.summary(),
    memory: input.peaks.memory,
    disk: input.peaks.disk,
    provider: input.provider,
    platform: input.platform,
    details: input.details,
  }
}

function assertCacheProtection(input: {
  casObjects: number
  casBytes: number
  expectedObjects: number
  expectedBytes: number
  tmpFiles: number
  layoutValid: boolean
}): void {
  assert.equal(input.tmpFiles, 0, '创作 CAS 临时文件未清理')
  assert.equal(input.layoutValid, true, '创作 CAS 目录布局异常')
  assert.ok(input.casObjects > 0)
  assert.equal(input.casObjects, input.expectedObjects)
  assert.equal(input.casBytes, input.expectedBytes)
}

function assertWorkerCacheClean(
  workerCas: Awaited<ReturnType<typeof inspectWorkerCas>>,
  minObjects: number,
): void {
  assert.ok(workerCas.objects >= minObjects, `Worker 缓存对象不足: ${workerCas.objects}`)
  assert.equal(workerCas.readonlyOk, true)
  assert.equal(workerCas.digestOk, true)
  assert.equal(workerCas.layoutValid, true)
  assert.equal(workerCas.tmpFiles, 0)
  assert.equal(workerCas.workEntries, 0)
}

function assertPreviewCacheReady(
  previewCache: Awaited<ReturnType<typeof inspectPreviewCache>>,
  files: number,
): void {
  assert.equal(previewCache.invalid, 0)
  assert.equal(previewCache.files, files)
  assert.equal(previewCache.states.ready, files)
}

type BaselineMedia = {
  upload: Awaited<ReturnType<typeof uploadSyntheticAsset>>
  preview: Awaited<ReturnType<typeof ensurePreviewFor>>
  reuse: Awaited<ReturnType<typeof ensurePreviewFor>>
}

async function baselineMedia(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
): Promise<BaselineMedia> {
  const upload = await uploadSyntheticAsset(env, fixtures, metrics, { label: 'upload.total', seed: 31 })
  const preview = await ensurePreviewFor({
    env,
    fixtures,
    video: fixtures.baselineVideo,
    metrics,
    label: 'preview.ensure',
    options: { withPlayback: true, expectedHit: false },
  })
  await mapPreviewOnce(env, preview.request, metrics, 'preview.map')
  const reuse = await ensurePreviewFor({
    env,
    fixtures,
    video: fixtures.baselineVideo,
    metrics,
    label: 'preview.reuse',
    options: { expectedHit: true },
  })
  return { upload, preview, reuse }
}

async function baselineBatch(env: QaLoadEnvironment, fixtures: QaLoadFixtures, metrics: LoadMetrics) {
  const batch = await runThirtyBatch(
    env,
    fixtures.books.baseline,
    'qa-load-baseline',
    metrics,
    'book.batch30',
  )
  const cas = await inspectBusinessCas(env.dirs.cas)
  assertCacheProtection({
    casObjects: cas.objects,
    casBytes: cas.bytes,
    expectedObjects: batch.statusAfter.cas.entries ?? 0,
    expectedBytes: batch.statusAfter.cas.bytes ?? 0,
    tmpFiles: cas.tmpFiles,
    layoutValid: cas.layoutValid,
  })
  return { batch, cas }
}

async function baselineCacheState(env: QaLoadEnvironment) {
  const workerCas = await inspectWorkerCas(env.dirs.workerWork)
  assertWorkerCacheClean(workerCas, 1)
  const previewCache = await inspectPreviewCache(env.dirs.previewCache)
  assertPreviewCacheReady(previewCache, 1)
  return { workerCas, previewCache }
}

function batchDetails(batch: Awaited<ReturnType<typeof runThirtyBatch>>): Record<string, unknown> {
  return {
    elapsedMs: batch.elapsedMs,
    summary: batch.batch.summary,
    casDelta: batch.casDelta,
    schedulerAfter: batch.statusAfter.scheduler,
    workTempFiles: batch.statusAfter.workTempFiles,
  }
}

function baselineDetails(
  media: BaselineMedia,
  batchState: Awaited<ReturnType<typeof baselineBatch>>,
  cacheState: Awaited<ReturnType<typeof baselineCacheState>>,
  depth: Awaited<ReturnType<typeof runDepthCapture>>,
): Record<string, unknown> {
  return {
    upload: { latencyMs: media.upload.latencyMs, byteSize: media.upload.byteSize, parts: media.upload.parts },
    preview: {
      cacheHit: media.preview.cacheHit,
      latencyMs: media.preview.latencyMs,
      playbackVerified: media.preview.playbackVerified,
    },
    previewReuse: { cacheHit: media.reuse.cacheHit },
    batch: batchDetails(batchState.batch),
    cas: batchState.cas,
    workerCas: cacheState.workerCas,
    previewCache: cacheState.previewCache,
    depth,
  }
}

async function baselineWorkloads(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
): Promise<{
  details: Record<string, unknown>
  platform: PlatformPhaseSummary
}> {
  const platformBefore = await capturePlatformSnapshot(env)
  const media = await baselineMedia(env, fixtures, metrics)
  const batchState = await baselineBatch(env, fixtures, metrics)
  const cacheState = await baselineCacheState(env)
  const depth = await runDepthCapture({
    env,
    fixtures,
    canvas: fixtures.canvases.baseline,
    video: fixtures.baselineVideo,
    idempotencyKey: 'qaload-depth-baseline',
    metrics,
    options: { download: true },
  })
  const platformAfter = await capturePlatformSnapshot(env)
  return {
    platform: summarizePlatformPhase(platformBefore, platformAfter),
    details: baselineDetails(media, batchState, cacheState, depth),
  }
}

export async function runBaselineScenario(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
): Promise<PhaseMeasurement> {
  env.provider.resetStats()
  const metrics = new LoadMetrics()
  const startedAt = performance.now()
  const result = await withSamplers(env, () => baselineWorkloads(env, fixtures, metrics))
  return phaseMeasurement({
    name: 'baseline',
    startedAt,
    metrics,
    peaks: result.peaks,
    provider: env.provider.stats(),
    platform: result.value.platform,
    details: result.value.details,
  })
}

type ConcurrentResults = {
  uploads: Awaited<ReturnType<typeof uploadSyntheticAsset>>[]
  previews: Awaited<ReturnType<typeof ensurePreviewFor>>[]
  batch: Awaited<ReturnType<typeof runThirtyBatch>>
  depths: Awaited<ReturnType<typeof runDepthCapture>>[]
}

async function launchConcurrent(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
): Promise<ConcurrentResults> {
  const uploads = Promise.all(
    Array.from({ length: 4 }, (_, index) =>
      uploadSyntheticAsset(env, fixtures, metrics, { label: 'upload.total', seed: 41 + index }),
    ),
  )
  const previews = Promise.all(
    fixtures.concurrentVideos.map((video) =>
      ensurePreviewFor({
        env,
        fixtures,
        video,
        metrics,
        label: 'preview.ensure',
        options: { withPlayback: true, expectedHit: false },
      }),
    ),
  )
  const batch = runThirtyBatch(env, fixtures.books.concurrent, 'qa-load-concurrent', metrics, 'book.batch30')
  const depths = Promise.all(
    fixtures.canvases.concurrent.map((canvas, index) =>
      runDepthCapture({
        env,
        fixtures,
        canvas,
        video: fixtures.baselineVideo,
        idempotencyKey: `qaload-depth-concurrent-${index + 1}`,
        metrics,
        options: { download: true },
      }),
    ),
  )
  const [uploadResults, previewResults, batchResult, depthResults] = await Promise.all([
    uploads,
    previews,
    batch,
    depths,
  ])
  return { uploads: uploadResults, previews: previewResults, batch: batchResult, depths: depthResults }
}

async function verifyConcurrentCache(env: QaLoadEnvironment, batch: ConcurrentResults['batch']) {
  const cas = await inspectBusinessCas(env.dirs.cas)
  assertCacheProtection({
    casObjects: cas.objects,
    casBytes: cas.bytes,
    expectedObjects: batch.statusAfter.cas.entries ?? 0,
    expectedBytes: batch.statusAfter.cas.bytes ?? 0,
    tmpFiles: cas.tmpFiles,
    layoutValid: cas.layoutValid,
  })
  const workerCas = await inspectWorkerCas(env.dirs.workerWork)
  assertWorkerCacheClean(workerCas, 5)
  const previewCache = await inspectPreviewCache(env.dirs.previewCache)
  assertPreviewCacheReady(previewCache, 5)
  return { cas, workerCas, previewCache }
}

function concurrentDetails(
  results: ConcurrentResults,
  pollStats: { rounds: number; errors: number },
  cacheState: Awaited<ReturnType<typeof verifyConcurrentCache>>,
): Record<string, unknown> {
  return {
    uploads: results.uploads.map((item) => ({
      latencyMs: item.latencyMs,
      byteSize: item.byteSize,
      parts: item.parts,
    })),
    previews: results.previews.map((item) => ({
      latencyMs: item.latencyMs,
      cacheHit: item.cacheHit,
      playbackVerified: item.playbackVerified,
    })),
    batch: batchDetails(results.batch),
    depths: results.depths,
    statusPolls: pollStats,
    cas: cacheState.cas,
    workerCas: cacheState.workerCas,
    previewCache: cacheState.previewCache,
  }
}

async function concurrentWorkloads(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
): Promise<{
  details: Record<string, unknown>
  platform: PlatformPhaseSummary
}> {
  const platformBefore = await capturePlatformSnapshot(env)
  const poller = startStatusPoller(env, fixtures, metrics)
  const run = await withPoller(poller, () => launchConcurrent(env, fixtures, metrics))
  const cacheState = await verifyConcurrentCache(env, run.value.batch)
  const platformAfter = await capturePlatformSnapshot(env)
  return {
    platform: summarizePlatformPhase(platformBefore, platformAfter),
    details: concurrentDetails(run.value, run.polls, cacheState),
  }
}

export async function runConcurrentScenario(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
): Promise<PhaseMeasurement> {
  env.provider.resetStats()
  const metrics = new LoadMetrics()
  const startedAt = performance.now()
  const result = await withSamplers(env, () => concurrentWorkloads(env, fixtures, metrics))
  return phaseMeasurement({
    name: 'concurrent',
    startedAt,
    metrics,
    peaks: result.peaks,
    provider: env.provider.stats(),
    platform: result.value.platform,
    details: result.value.details,
  })
}
