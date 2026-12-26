import type { runBaselineScenario, runConcurrentScenario } from './qa-load-scenarios.mts'
import type { runQueueScenarios } from './qa-load-queues.mts'
import type { CleanupOutcome } from './qa-load-cleanup.mts'
import { TRANSCODE_MAX_ACTIVE } from './qa-load-queue-shared.mts'
import { writeSafeEvidence } from '../../../../tools/dev/integration/evidence.mts'
import type { LatencySummary, MemoryPeak, DiskPeak } from './qa-load-metrics.mts'

type Group = 'baseline' | 'concurrent'

export function latencyChecks(group: Group, latency: Record<string, LatencySummary>, wait: LatencySummary) {
  const media = group === 'baseline' ? 1 : 4
  const depths = group === 'baseline' ? 1 : 8
  function check(metric: string, expectedCount: number, maxP95Ms?: number) {
    const sample = metric === 'queueWait' ? wait : latency[metric]
    const { count = 0, p95Ms = null } = sample ?? {}
    const passed =
      count === expectedCount &&
      p95Ms !== null &&
      Number.isFinite(p95Ms) &&
      p95Ms >= 0 &&
      (maxP95Ms === undefined || p95Ms <= maxP95Ms)
    return { metric, expectedCount, count, maxP95Ms, p95Ms, passed }
  }
  return [
    check('upload.total', media, 1000),
    check('preview.ensure', media, 2000),
    check('preview.ensure.playback', media),
    check('depth.submit', depths, 1000),
    check('depth.submit.video', depths),
    check('book.batch30', 1, 120000),
    check('queueWait', media, 500),
  ]
}

export function casCheck(delta: Record<string, number>) {
  const { hits = NaN, misses = NaN } = delta
  const valid = [hits, misses].every((n) => Number.isSafeInteger(n) && n >= 0)
  const rate = valid && hits + misses > 0 ? hits / (hits + misses) : null
  const minRate = 0.5
  return { metric: 'casHitRate', hits, misses, rate, minRate, passed: rate !== null && rate >= minRate }
}

export function resourceChecks(phase: {
  memory: Pick<MemoryPeak, 'samples' | 'peakTotalRssKb'>
  disk: Pick<DiskPeak, 'samples' | 'peakTotalKb'>
}) {
  const { memory, disk } = phase
  function peak(metric: string, samples: number, actualKb: number, maxKb: number) {
    const passed = Number.isSafeInteger(samples) && samples > 0 && actualKb > 0 && actualKb <= maxKb
    return { metric, samples, actualKb, maxKb, passed }
  }
  return [
    peak('peakTotalRssKb', memory.samples, memory.peakTotalRssKb, 3 * 1024 ** 2),
    peak('peakTotalKb', disk.samples, disk.peakTotalKb, 1024 ** 2),
  ]
}

export type CapacityChecks = Record<string, Check[]>
type Check = { metric: string; passed: boolean }
export async function recordCapacity(
  path: string,
  summary: Record<string, unknown>,
  checks: CapacityChecks,
  secrets: readonly string[],
) {
  const failures = Object.entries(checks).flatMap(([group, items]) =>
    items.filter((item) => !item.passed).map((item) => group + '.' + item.metric),
  )
  for (const group of ['baseline', 'concurrent', 'queues', 'cleanup']) {
    if (!checks[group]?.length) failures.push(group + '.missing')
  }
  const passed = failures.length === 0
  await writeSafeEvidence(path, { ...summary, acceptance: { passed, checks, failures } }, secrets)
  if (!passed) throw new Error('QA-LOAD 超标或缺测：' + failures.join(', ') + '；证据 ' + path)
}

export function concurrencyCheck(metric: string, actual: number | undefined, maxActive: number | undefined) {
  const passed =
    actual !== undefined &&
    maxActive !== undefined &&
    Number.isSafeInteger(actual) &&
    Number.isSafeInteger(maxActive) &&
    actual > 0 &&
    actual <= maxActive
  return { metric, actual, maxActive, passed }
}

function exact(metric: string, actual: number | undefined, expected: number) {
  return { metric, actual, expected, passed: actual === expected }
}

type NormalPhase = Awaited<ReturnType<typeof runBaselineScenario | typeof runConcurrentScenario>>
type FaultPhase = Awaited<ReturnType<typeof runQueueScenarios>>

function commonChecks(phase: NormalPhase | FaultPhase) {
  const { queuePeak: peak, newQueueRows } = phase.platform
  const { maxActiveModelCalls, maxActiveModelSubmits } = phase.provider
  return [
    ...resourceChecks(phase),
    exact('queueReleased', peak.released, newQueueRows),
    exact('queueRemaining', peak.active + peak.queued, 0),
    {
      metric: 'tempDiskReservation',
      minBytes: 1,
      actual: peak.peakActiveTempDiskBytes,
      passed: peak.peakActiveTempDiskBytes > 0,
    },
    {
      metric: 'simulatedProvider',
      maxActiveModelCalls,
      maxActiveModelSubmits,
      passed: [maxActiveModelCalls, maxActiveModelSubmits].every((n) => Number.isSafeInteger(n) && n > 0),
    },
  ]
}

export function normalChecks(group: Group, phase: NormalPhase) {
  const { details, platform } = phase
  const { summary, casDelta, schedulerAfter } = details.batch
  const { peakActive, maxParallel, peakReservedBytes, diskBudgetBytes } = summary.concurrency
  const previews = 'previews' in details ? details.previews : [details.preview]
  const depths = 'depths' in details ? details.depths : [details.depth]
  const media = group === 'baseline' ? 1 : 4
  return [
    ...commonChecks(phase),
    ...latencyChecks(group, phase.latency, platform.queueWait),
    exact('queueRows', platform.newQueueRows, media),
    exact('playbackVerified', previews.filter((item) => item.playbackVerified).length, media),
    exact('videoVerified', depths.filter((item) => item.videoVerified).length, group === 'baseline' ? 1 : 8),
    exact('batchCompleted', summary.completed, 30),
    casCheck(casDelta),
    concurrencyCheck('book', peakActive, maxParallel),
    concurrencyCheck('scheduler', schedulerAfter.peakActive, schedulerAfter.maxParallel),
    {
      metric: 'bookReservation',
      peakReservedBytes,
      diskBudgetBytes,
      passed: peakReservedBytes > 0 && peakReservedBytes <= diskBudgetBytes,
    },
  ]
}

export function faultChecks(phase: FaultPhase) {
  const { executor, bookQuota, platform } = phase.details
  const { scheduler } = bookQuota.finalStatus
  return [
    ...commonChecks(phase),
    concurrencyCheck('book', scheduler.peakActive, scheduler.maxParallel),
    concurrencyCheck('transcodeABC', platform.limitedPeak, TRANSCODE_MAX_ACTIVE),
    ...executor.concurrency.flatMap(({ queue, peak, maxActive, heavyPeak, heavyMaxActive }) => [
      concurrencyCheck(queue, peak, maxActive),
      { metric: queue + '.heavy', heavyPeak, heavyMaxActive, passed: heavyPeak <= heavyMaxActive },
    ]),
  ]
}

export function cleanupChecks(outcome: CleanupOutcome) {
  const { residual } = outcome
  return [
    {
      metric: 'cleanup',
      expected: 'ok',
      actual: outcome.cleanup?.status,
      passed: outcome.cleanup?.status === 'ok',
    },
    { metric: 'workspaceRemoved', expected: true, passed: outcome.workspaceRemoved === true },
    exact('queueEntries', residual?.queueEntries, 0),
    exact('observabilityRecords', residual?.observabilityRecords, 0),
    exact('queueEntriesTotal', residual?.queueEntriesTotal, 0),
    exact('observabilityTotal', residual?.observabilityTotal, 0),
  ]
}
