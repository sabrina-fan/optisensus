import { asRecord, type JsonRecord } from './identity-client.ts'
import { isNonEmptyText, isNonNegativeInt, isPositiveInt } from './narration-parse-primitives.ts'
import { parseTaskSummary } from './narration-summary-parse.ts'
import type {
  JmCleanupReport,
  JmPurgeResult,
  JmTaskDeletionAction,
  JmTaskTrashEntry,
  JmTaskTrashTrace,
} from './narration-types.ts'

function parseTraceAction(value: unknown): JmTaskDeletionAction | undefined {
  if (value === 'deleted' || value === 'restored' || value === 'purged') return value
  return undefined
}

function parseTrace(value: unknown): JmTaskTrashTrace | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const action = parseTraceAction(record.action)
  if (!action || !isNonEmptyText(record.at, 64) || !isPositiveInt(record.version)) return undefined
  return { action, at: record.at, version: record.version }
}

function parseTraceList(value: unknown): JmTaskTrashTrace[] | undefined {
  if (!Array.isArray(value)) return undefined
  const trace: JmTaskTrashTrace[] = []
  for (const item of value) {
    const parsed = parseTrace(item)
    if (!parsed) return undefined
    trace.push(parsed)
  }
  return trace
}

function entryMatchesSummary(
  record: JsonRecord,
  summary: NonNullable<ReturnType<typeof parseTaskSummary>>,
): boolean {
  return (
    summary.id === record.id &&
    summary.projectId === record.projectId &&
    summary.name === record.name &&
    summary.version === record.version
  )
}

export function parseTaskTrashEntry(value: unknown): JmTaskTrashEntry | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const summary = parseTaskSummary(record.summary)
  const trace = parseTraceList(record.trace)
  if (!summary || !trace) return undefined
  if (
    !isNonEmptyText(record.id, 128) ||
    !isNonEmptyText(record.projectId, 128) ||
    !isNonEmptyText(record.name, 80) ||
    !isNonEmptyText(record.deletedAt, 64) ||
    !isPositiveInt(record.version) ||
    !entryMatchesSummary(record, summary)
  ) {
    return undefined
  }
  return {
    id: record.id,
    projectId: record.projectId,
    name: record.name,
    deletedAt: record.deletedAt,
    version: record.version,
    summary,
    trace,
  }
}

export function parseTaskTrashEnvelope(payload: unknown): JmTaskTrashEntry[] | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || !Array.isArray(body.tasks)) return undefined
  const entries: JmTaskTrashEntry[] = []
  for (const item of body.tasks) {
    const entry = parseTaskTrashEntry(item)
    if (!entry) return undefined
    entries.push(entry)
  }
  return entries
}

export function parseTaskDeleteEnvelope(payload: unknown): JmTaskTrashEntry | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  return parseTaskTrashEntry(body.task)
}

function parseCleanupReport(value: unknown): JmCleanupReport | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const fields = [
    'scanned',
    'markedVersions',
    'deletedVersions',
    'deletedObjects',
    'cleanedUploads',
    'cleanedWrites',
    'retained',
  ] as const
  if (!fields.every((field) => isNonNegativeInt(record[field]))) return undefined
  return {
    scanned: record.scanned as number,
    markedVersions: record.markedVersions as number,
    deletedVersions: record.deletedVersions as number,
    deletedObjects: record.deletedObjects as number,
    cleanedUploads: record.cleanedUploads as number,
    cleanedWrites: record.cleanedWrites as number,
    retained: record.retained as number,
  }
}

function parsePurge(value: unknown): JmPurgeResult | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const cleanup = parseCleanupReport(record.cleanup)
  if (
    !isNonEmptyText(record.taskId, 128) ||
    typeof record.alreadyPurged !== 'boolean' ||
    !isNonNegativeInt(record.releasedHolds) ||
    !isNonEmptyText(record.purgedAt, 64) ||
    cleanup === undefined
  ) {
    return undefined
  }
  return {
    taskId: record.taskId,
    alreadyPurged: record.alreadyPurged,
    releasedHolds: record.releasedHolds,
    cleanup,
    purgedAt: record.purgedAt,
  }
}

export function parseTaskPurgeEnvelope(payload: unknown): JmPurgeResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  return parsePurge(body.purge)
}
