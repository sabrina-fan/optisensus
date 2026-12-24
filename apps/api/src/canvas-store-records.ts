import { parseCanvasDocument, parseCanvasPackage } from './canvas/index.js'
import { parseCanvasScope, parseProjectName, requireCanvasWorkbench } from './canvas/scope.js'
import type {
  CanvasDocument,
  CanvasProject,
  CanvasProjectStatus,
  CanvasProjectSummary,
  CanvasScope,
} from './canvas/index.js'
import { timestampValue, type Fail } from './canvas/validate.js'

export type Row = Record<string, unknown>

const internalFail: Fail = (message) => {
  throw new Error(message)
}

function stringField(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string' && value.length > 0) return value
  throw new Error(`画布记录字段 ${key} 损坏`)
}

function dateField(row: Row, key: string): string {
  const value = row[key]
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString()
  if (typeof value === 'string') return timestampValue(value, `画布字段 ${key}`, internalFail)
  throw new Error(`画布记录时间字段 ${key} 损坏`)
}

function deletedAtField(row: Row): string | null {
  const value = row.deletedAt
  return value === null || value === undefined ? null : dateField(row, 'deletedAt')
}

export function versionField(row: Row): number {
  const value = row.version
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 1) return value
  throw new Error('画布记录版本字段损坏')
}

function statusField(row: Row): CanvasProjectStatus {
  const value = row.status
  if (value === 'active' || value === 'deleted') return value
  throw new Error('画布记录状态字段损坏')
}

export function summaryView(row: Row): CanvasProjectSummary {
  return {
    id: stringField(row, 'id'),
    name: stringField(row, 'name'),
    version: versionField(row),
    status: statusField(row),
    createdAt: dateField(row, 'createdAt'),
    updatedAt: dateField(row, 'updatedAt'),
    deletedAt: deletedAtField(row),
  }
}

export function projectView(row: Row): CanvasProject {
  return { ...summaryView(row), document: parseCanvasDocument(row.document) }
}

export function checkedScope(value: unknown): CanvasScope {
  const scope = parseCanvasScope(value)
  requireCanvasWorkbench(scope)
  return scope
}

export function scopeWhere(scope: CanvasScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

export function createRowData(
  scope: CanvasScope,
  id: string,
  name: string,
  document: CanvasDocument,
  now: Date,
) {
  return {
    id,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    name,
    status: 'active',
    version: 1,
    document,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }
}

export function importedRowData(
  scope: CanvasScope,
  id: string,
  item: ReturnType<typeof parseCanvasPackage>[number],
  now: Date,
) {
  const createdAt = new Date(timestampValue(item.createdAt, '画布创建时间', internalFail))
  const document = parseCanvasDocument(item.document)
  document.autoTitlePending = false
  return {
    id,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    name: parseProjectName(item.name),
    status: 'active',
    version: 1,
    document,
    createdAt,
    updatedAt: now,
    deletedAt: null,
  }
}
