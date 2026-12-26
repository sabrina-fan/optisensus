import type { JmTaskRecord } from './jm/types.ts'
import type { JmTourOperationRecord, JmTourRouteVersionRecord } from './jm/tour-records.ts'
import { isTourSegmentFrozen, isTourTaskLocked } from './jm/tour/plan.ts'
import type { TourSegmentSummary, TourSettings } from './jm/tour/types.ts'

export type JmTourTaskSummaryView = {
  enabled: boolean
  locked: boolean
  segment_count: number
  frozen_segments: number[]
  pending_segments: number[]
}

export type JmTourRouteVersionView = {
  id: string
  route_version: number
  task_version: number
  source: JmTourRouteVersionRecord['source']
  snapshot_digest: string
  snapshot: JmTourRouteVersionRecord['snapshot']
  created_at: string
}

export type JmTourOperationView = {
  id: string
  sequence: number
  kind: JmTourOperationRecord['kind']
  before_task_version: number
  after_task_version: number
  before_route_version: number | null
  after_route_version: number
  before_snapshot: JmTourOperationRecord['beforeSnapshot']
  after_snapshot: JmTourOperationRecord['afterSnapshot']
  updated_segments: number[]
  unchanged_segments: number[]
  summary: JmTourOperationRecord['summary']
  created_at: string
}

export type JmTourDetailView = {
  task_id: string
  enabled: boolean
  locked: boolean
  segment_count: number
  pending_segments: number[]
  frozen_segments: number[]
  settings: TourSettings | null
  route_version: number
  snapshot: JmTourRouteVersionRecord['snapshot'] | null
  segments: TourSegmentSummary[]
  route_versions: JmTourRouteVersionView[]
  operations: JmTourOperationView[]
}

function tourSegments(task: JmTaskRecord): { frozen: number[]; pending: number[] } {
  const frozen: number[] = []
  const pending: number[] = []
  task.segments.forEach((segment, position) => {
    if (isTourSegmentFrozen(segment)) frozen.push(position)
    else pending.push(position)
  })
  return { frozen, pending }
}

export function tourTaskSummary(task: JmTaskRecord): JmTourTaskSummaryView {
  const segments = tourSegments(task)
  return {
    enabled: task.kind === 'tour' && task.tourSettings !== null,
    locked: task.kind === 'tour' ? isTourTaskLocked(task) : task.spent !== 0,
    segment_count: task.segments.length,
    frozen_segments: segments.frozen,
    pending_segments: segments.pending,
  }
}

// Return immutable full snapshots by default. The history list needs no segment
// bodies. Its digest identifies the archived original, not the summary projection.
function historySnapshot(snapshot: JmTourRouteVersionRecord['snapshot'], brief: boolean) {
  if (!brief) return snapshot
  return {
    kind: 'tour_route_summary',
    digest: snapshot.digest ?? null,
    route_plan: snapshot.route_plan ?? null,
  }
}

export function tourHistoryView(
  versions: readonly JmTourRouteVersionRecord[],
  operations: readonly JmTourOperationRecord[],
  brief: boolean,
) {
  return {
    route_versions: versions.map((version) => tourRouteVersionView(version, brief)),
    operations: operations.map((operation) => tourOperationView(operation, brief)),
  }
}

function tourRouteVersionView(record: JmTourRouteVersionRecord, brief: boolean): JmTourRouteVersionView {
  return {
    id: record.id,
    route_version: record.routeVersion,
    task_version: record.taskVersion,
    source: record.source,
    snapshot_digest: record.snapshotDigest,
    snapshot: historySnapshot(record.snapshot, brief),
    created_at: record.createdAt,
  }
}

function tourOperationView(record: JmTourOperationRecord, brief: boolean): JmTourOperationView {
  return {
    id: record.id,
    sequence: record.sequence,
    kind: record.kind,
    before_task_version: record.beforeTaskVersion,
    after_task_version: record.afterTaskVersion,
    before_route_version: record.beforeRouteVersion,
    after_route_version: record.afterRouteVersion,
    before_snapshot: record.beforeSnapshot && historySnapshot(record.beforeSnapshot, brief),
    after_snapshot: historySnapshot(record.afterSnapshot, brief),
    updated_segments: record.updatedSegments,
    unchanged_segments: record.unchangedSegments,
    summary: record.summary,
    created_at: record.createdAt,
  }
}

export function tourDetailView(
  task: JmTaskRecord,
  versions: readonly JmTourRouteVersionRecord[],
  operations: readonly JmTourOperationRecord[],
  summaries: readonly TourSegmentSummary[] = [],
  summaryHistory = false,
): JmTourDetailView {
  const segments = tourSegments(task)
  const latest = versions[0] ?? null
  return {
    task_id: task.id,
    enabled: task.kind === 'tour' && task.tourSettings !== null,
    locked: isTourTaskLocked(task),
    segment_count: task.segments.length,
    pending_segments: segments.pending,
    frozen_segments: segments.frozen,
    settings: task.tourSettings,
    route_version: latest?.routeVersion ?? 0,
    snapshot: latest?.snapshot ?? null,
    segments: [...summaries],
    ...tourHistoryView(versions, operations, summaryHistory),
  }
}
