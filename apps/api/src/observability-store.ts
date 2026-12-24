import { randomUUID } from 'node:crypto'
import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import {
  sanitizeResultSummary,
  type ObservabilityCategory,
  type ObservabilityFilter,
  type ObservabilityRecordInput,
  type ObservabilityRecordRow,
  type ObservabilityScope,
} from './observability-records.js'

type Row = Record<string, unknown>

export type ObservabilityStore = {
  record(input: ObservabilityRecordInput): Promise<ObservabilityRecordRow>
  list(scope: ObservabilityScope, filter: ObservabilityFilter): Promise<ObservabilityRecordRow[]>
  disconnect(): Promise<void>
}

function str(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function dateIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString()
  return new Date(0).toISOString()
}

function summaryOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return sanitizeResultSummary(value)
}

function categoryOf(value: unknown): ObservabilityCategory {
  return value === 'audit' || value === 'error' || value === 'external_request' ? value : 'event'
}

function rowOf(row: Row): ObservabilityRecordRow {
  return {
    id: str(row.id),
    traceId: str(row.traceId),
    workspaceId: str(row.workspaceId),
    workbench: str(row.workbench),
    projectId: strOrNull(row.projectId),
    category: categoryOf(row.category),
    action: str(row.action),
    outcome: str(row.outcome),
    actorId: strOrNull(row.actorId),
    resourceType: strOrNull(row.resourceType),
    resourceId: strOrNull(row.resourceId),
    resourceVersion: numOrNull(row.resourceVersion),
    requestDigest: strOrNull(row.requestDigest),
    resultSummary: summaryOf(row.resultSummary),
    errorCode: strOrNull(row.errorCode),
    durationMs: num(row.durationMs),
    createdAt: dateIso(row.createdAt),
  }
}

function valueOrNull<T>(value: T | undefined | null): T | null {
  return value ?? null
}

function traceOf(value: string | undefined): string {
  return value ?? 'trace-unavailable'
}

function durationOf(value: number | undefined): number {
  return Math.max(0, Math.trunc(value ?? 0))
}

function summaryField(value: unknown): Row {
  const summary = sanitizeResultSummary(value)
  return summary === null ? {} : { resultSummary: summary }
}

function recordData(input: ObservabilityRecordInput): Row {
  return {
    id: `obs_${randomUUID()}`,
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    workbench: input.scope.workbench,
    projectId: valueOrNull(input.scope.projectId),
    traceId: traceOf(input.traceId),
    category: input.category,
    action: input.action,
    outcome: input.outcome,
    actorId: valueOrNull(input.actorId),
    resourceType: valueOrNull(input.resourceType),
    resourceId: valueOrNull(input.resourceId),
    resourceVersion: valueOrNull(input.resourceVersion),
    requestDigest: valueOrNull(input.requestDigest),
    ...summaryField(input.resultSummary),
    errorCode: valueOrNull(input.errorCode),
    durationMs: durationOf(input.durationMs),
    createdAt: input.createdAt ?? new Date(),
  }
}

function filterWhere(scope: ObservabilityScope, filter: ObservabilityFilter): Row {
  const where: Row = {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
  const projectId = filter.projectId ?? scope.projectId
  if (projectId !== undefined && projectId !== null) where.projectId = projectId
  if (filter.traceId !== undefined) where.traceId = filter.traceId
  if (filter.category !== undefined) where.category = filter.category
  if (filter.action !== undefined) where.action = filter.action
  return where
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return 200
  return Math.max(1, Math.min(5000, Math.trunc(limit)))
}

function connectStore(client: ConnectedBusinessClient): ObservabilityStore {
  const delegate = client.observabilityRecord
  return {
    async record(input) {
      const row = await delegate.create({ data: recordData(input) })
      return rowOf(row)
    },
    async list(scope, filter) {
      const rows = await delegate.findMany({
        where: filterWhere(scope, filter),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: clampLimit(filter.limit),
      })
      return rows.map(rowOf)
    },
    async disconnect() {
      await client.$disconnect().catch(() => undefined)
    },
  }
}

export async function connectObservabilityStore(url: string): Promise<ObservabilityStore> {
  const client = await connectGeneratedClient('business', url)
  return connectStore(client)
}
