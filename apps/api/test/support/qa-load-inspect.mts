import {
  latencySummary,
  queueReservationPeak,
  type LatencySummary,
  type QueueReservationPeak,
} from './qa-load-metrics.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import type {
  RuntimeObservabilityRow,
  RuntimeQueueRow,
  RuntimeTableCounts,
} from '../../../../infrastructure/database/support/qa-load-runtime-db.mts'

export type PlatformSnapshot = {
  queueRows: RuntimeQueueRow[]
  observability: RuntimeObservabilityRow[]
  counts: RuntimeTableCounts
}

export type PlatformPhaseSummary = {
  newQueueRows: number
  queuePeak: QueueReservationPeak
  queueWait: LatencySummary
  platformRequests: number
  platformLatency: LatencySummary
  operationLatency: Record<string, LatencySummary>
  statusCounts: Record<string, number>
}

export function namespacePrefix(env: QaLoadEnvironment): string {
  return `ns_${env.runId}_`
}

export async function capturePlatformSnapshot(env: QaLoadEnvironment): Promise<PlatformSnapshot> {
  const prefix = namespacePrefix(env)
  return {
    queueRows: await env.runtimeDb.queueRows(prefix),
    observability: await env.runtimeDb.observabilityRows(prefix),
    counts: await env.runtimeDb.counts(prefix),
  }
}

function waitTimesMs(rows: readonly RuntimeQueueRow[]): number[] {
  const waits: number[] = []
  for (const row of rows) {
    if (row.startedAt === null) continue
    const enqueued = Date.parse(row.enqueuedAt)
    const started = Date.parse(row.startedAt)
    if (Number.isFinite(enqueued) && Number.isFinite(started) && started >= enqueued) {
      waits.push(started - enqueued)
    }
  }
  return waits
}

export function summarizePlatformPhase(
  before: PlatformSnapshot,
  after: PlatformSnapshot,
): PlatformPhaseSummary {
  const seenQueueIds = new Set(before.queueRows.map((row) => row.executionId))
  const newRows = after.queueRows.filter((row) => !seenQueueIds.has(row.executionId))
  const newObservability = after.observability.slice(before.observability.length)
  const operations: Record<string, number[]> = {}
  const statusCounts: Record<string, number> = {}
  const durations: number[] = []
  for (const row of newObservability) {
    const list = operations[row.operation] ?? []
    list.push(row.durationMs)
    operations[row.operation] = list
    durations.push(row.durationMs)
    const key = String(row.statusCode)
    statusCounts[key] = (statusCounts[key] ?? 0) + 1
  }
  const operationLatency: Record<string, LatencySummary> = {}
  for (const [operation, samples] of Object.entries(operations).sort(([a], [b]) => a.localeCompare(b))) {
    operationLatency[operation] = latencySummary(samples)
  }
  return {
    newQueueRows: newRows.length,
    queuePeak: queueReservationPeak(newRows),
    queueWait: latencySummary(waitTimesMs(newRows)),
    platformRequests: newObservability.length,
    platformLatency: latencySummary(durations),
    operationLatency,
    statusCounts,
  }
}
