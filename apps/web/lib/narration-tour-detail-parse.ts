import { parseTaskValue } from './narration-parse.ts'
import type { TourReadResult, TourWriteResult } from './narration-tour-results.ts'
import {
  asRecord,
  intArray,
  isNonNegativeInt,
  isPositiveInt,
  isText,
  parseList,
  type JsonRecord,
} from './narration-tour-parse-primitives.ts'
import {
  parsePacing,
  parseSegments,
  parseSnapshot,
  parseHistorySnapshot,
} from './narration-tour-snapshot-parse.ts'
import {
  parseTourSettings,
  type JmTourDetail,
  type JmTourHistory,
  type JmTourOperation,
  type JmTourRouteVersion,
  type TourSettings,
} from './narration-tour-types.ts'

function parseRouteVersion(value: unknown): JmTourRouteVersion | undefined {
  const record = asRecord(value)
  if (!record || !isText(record.id, 128)) return undefined
  if (!isPositiveInt(record.route_version) || !isPositiveInt(record.task_version)) return undefined
  if (!isText(record.source, 64) || !isText(record.snapshot_digest, 64)) return undefined
  if (!isText(record.created_at, 64)) return undefined
  const snapshot = parseHistorySnapshot(record.snapshot, record.snapshot_digest)
  if (snapshot === undefined) return undefined
  return {
    id: record.id,
    route_version: record.route_version,
    task_version: record.task_version,
    source: record.source,
    snapshot_digest: record.snapshot_digest,
    snapshot,
    created_at: record.created_at,
  }
}

function operationHead(record: JsonRecord) {
  const { id, kind, sequence, after_route_version, before_route_version } = record
  const { after_task_version, before_task_version, created_at } = record
  if (!isText(id, 128)) return undefined
  if (!isText(kind, 64)) return undefined
  if (!isPositiveInt(sequence)) return undefined
  if (!isPositiveInt(after_route_version)) return undefined
  if (!isNonNegativeInt(after_task_version)) return undefined
  if (!isNonNegativeInt(before_task_version)) return undefined
  if (!isText(created_at, 64)) return undefined
  if (before_route_version !== null) {
    if (!isPositiveInt(before_route_version)) return undefined
  }
  return {
    id,
    kind,
    sequence,
    after_route_version,
    before_route_version,
    after_task_version,
    before_task_version,
    created_at,
  }
}

function parseOperation(value: unknown): JmTourOperation | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const head = operationHead(record)
  if (!head) return undefined
  const beforeSnapshot = parseHistorySnapshot(record.before_snapshot)
  const afterSnapshot = parseHistorySnapshot(record.after_snapshot)
  const updated = intArray(record.updated_segments)
  const unchanged = intArray(record.unchanged_segments)
  const summary = asRecord(record.summary)
  if (beforeSnapshot === undefined) return undefined
  if (afterSnapshot === undefined || afterSnapshot === null) return undefined
  if (updated === undefined || unchanged === undefined || !summary) return undefined
  return {
    ...head,
    before_snapshot: beforeSnapshot,
    after_snapshot: afterSnapshot,
    updated_segments: updated,
    unchanged_segments: unchanged,
    summary,
  }
}

function parseOperations(value: unknown): JmTourOperation[] | undefined {
  return parseList(value, parseOperation)
}

function parseVersions(value: unknown): JmTourRouteVersion[] | undefined {
  return parseList(value, parseRouteVersion)
}

function detailHead(record: JsonRecord) {
  const { task_id, enabled, locked, segment_count, route_version } = record
  if (!isText(task_id, 128)) return undefined
  if (typeof enabled !== 'boolean') return undefined
  if (typeof locked !== 'boolean') return undefined
  if (!isNonNegativeInt(segment_count)) return undefined
  if (!isNonNegativeInt(route_version)) return undefined
  return { task_id, enabled, locked, segment_count, route_version }
}

function parseDetail(value: unknown): JmTourDetail | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const head = detailHead(record)
  if (!head) return undefined
  const pending = intArray(record.pending_segments)
  const frozen = intArray(record.frozen_segments)
  const settings = parseSnapshotSettings(record.settings)
  const snapshot = parseSnapshot(record.snapshot)
  const segments = parseSegments(record.segments)
  const versions = parseVersions(record.route_versions)
  const operations = parseOperations(record.operations)
  if (pending === undefined || frozen === undefined) return undefined
  if (settings === undefined || snapshot === undefined) return undefined
  if (segments === undefined || versions === undefined || operations === undefined) return undefined
  return {
    ...head,
    pending_segments: pending,
    frozen_segments: frozen,
    settings,
    snapshot,
    segments,
    route_versions: versions,
    operations,
  }
}

function parseSnapshotSettings(value: unknown): TourSettings | null | undefined {
  if (value === null) return null
  return parseTourSettings(value)
}

export function parseTourReadEnvelope(payload: unknown): TourReadResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const task = parseTaskValue(body.task)
  const tour = parseDetail(body.tour)
  return task && tour ? { task, tour } : undefined
}

export function parseTourWriteEnvelope(payload: unknown): TourWriteResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const task = parseTaskValue(body.task)
  const tour = parseDetail(body.tour)
  const updated = intArray(body.updated_segments)
  const unchanged = intArray(body.unchanged_segments)
  if (!task || !tour || !updated || !unchanged) return undefined
  const pacing = body.pacing === undefined || body.pacing === null ? null : parsePacing(body.pacing)
  if (pacing === undefined) return undefined
  return {
    task,
    updatedSegments: updated,
    unchangedSegments: unchanged,
    pacing,
    tour,
  }
}

export function parseTourHistoryEnvelope(payload: unknown): JmTourHistory | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || !isText(body.task_id, 128)) return undefined
  if (typeof body.enabled !== 'boolean' || !isNonNegativeInt(body.route_version)) return undefined
  const versions = parseVersions(body.route_versions)
  const operations = parseOperations(body.operations)
  if (!versions || !operations) return undefined
  return {
    task_id: body.task_id,
    enabled: body.enabled,
    route_version: body.route_version,
    route_versions: versions,
    operations,
  }
}
