import { requestDigestOf } from './observability-digest.js'
import { sanitizeLogString } from './observability-log.js'

export type ObservabilityCategory = 'event' | 'audit' | 'error' | 'external_request'

export const OBSERVABILITY_CATEGORIES: readonly ObservabilityCategory[] = [
  'event',
  'audit',
  'error',
  'external_request',
]

export type ObservabilityScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly projectId?: string | null
}

export type ObservabilityRecordInput = {
  readonly scope: ObservabilityScope
  readonly traceId?: string
  readonly category: ObservabilityCategory
  readonly action: string
  readonly outcome: string
  readonly actorId?: string | null
  readonly resourceType?: string | null
  readonly resourceId?: string | null
  readonly resourceVersion?: number | null
  readonly requestDigest?: string | null
  readonly resultSummary?: unknown
  readonly errorCode?: string | null
  readonly durationMs?: number
  readonly createdAt?: Date
}

export type ObservabilityRecordView = {
  readonly traceId: string
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string | null
  readonly category: ObservabilityCategory
  readonly action: string
  readonly outcome: string
  readonly actorId: string | null
  readonly resourceType: string | null
  readonly resourceId: string | null
  readonly resourceVersion: number | null
  readonly requestDigest: string | null
  readonly resultSummary: Record<string, unknown> | null
  readonly errorCode: string | null
  readonly durationMs: number
  readonly createdAt: string
}

export type ObservabilityRecordRow = ObservabilityRecordView & { readonly id: string }

export type ObservabilityFilter = {
  readonly traceId?: string
  readonly category?: ObservabilityCategory
  readonly action?: string
  readonly projectId?: string
  readonly limit?: number
}

const SUMMARY_KEYS = new Set([
  'status',
  'progress',
  'executionStatus',
  'executionId',
  'usageId',
  'executionKind',
  'workerAttempt',
  'version',
  'latestVersion',
  'kind',
  'name',
  'contentType',
  'width',
  'height',
  'byteSize',
  'sha256',
  'errorCode',
  'replayed',
  'authorizationState',
  'cancelRequested',
  'approvalStatus',
  'taskKind',
  'operation',
  'httpStatus',
  'method',
  'route',
  'templateId',
  'sourceVersion',
  'retired',
  'attempt',
  'count',
  'decision',
  'batchId',
  'recordId',
  'caseCount',
  'recordCount',
  'completedCount',
  'failedCount',
  'exportedCount',
  'pendingCount',
  'skipped',
  'exportApproved',
  'recordStatus',
  'exportStatus',
  'exportAttempts',
  'verdict',
  'score',
  'reviewRevision',
  'toolCallCount',
  'invocationId',
  'profileKey',
  'modelId',
])

function sanitizeSummaryValue(value: unknown): unknown {
  if (typeof value === 'string') return sanitizeLogString(value).slice(0, 200)
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value
  return undefined
}

export function sanitizeResultSummary(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const result: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!SUMMARY_KEYS.has(key)) continue
    const sanitized = sanitizeSummaryValue(entry)
    if (sanitized !== undefined) result[key] = sanitized
  }
  return Object.keys(result).length > 0 ? result : null
}

export function publicRecord(row: ObservabilityRecordRow): ObservabilityRecordView {
  return {
    traceId: row.traceId,
    workspaceId: row.workspaceId,
    workbench: row.workbench,
    projectId: row.projectId,
    category: row.category,
    action: row.action,
    outcome: row.outcome,
    actorId: row.actorId,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    resourceVersion: row.resourceVersion,
    requestDigest: row.requestDigest,
    resultSummary: row.resultSummary,
    errorCode: row.errorCode,
    durationMs: row.durationMs,
    createdAt: row.createdAt,
  }
}

export function auditExportRecord(row: ObservabilityRecordRow): Record<string, unknown> {
  return {
    id: row.id,
    traceId: row.traceId,
    category: row.category,
    action: row.action,
    outcome: row.outcome,
    actorId: row.actorId,
    workspaceId: row.workspaceId,
    workbench: row.workbench,
    projectId: row.projectId,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    resourceVersion: row.resourceVersion,
    requestDigest: row.requestDigest,
    resultSummary: sanitizeResultSummary(row.resultSummary),
    errorCode: row.errorCode,
    durationMs: row.durationMs,
    createdAt: row.createdAt,
  }
}

export { requestDigestOf }
