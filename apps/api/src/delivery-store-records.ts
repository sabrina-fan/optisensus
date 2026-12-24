import type {
  DeliveryArchiveRecord,
  DeliveryGrantRecord,
  DeliveryItemKind,
  DeliveryItemRecord,
  DeliveryItemStatus,
  DeliveryScope,
  DeliveryStatus,
  DeliveryWorkbench,
} from './delivery/index.js'

export type Row = Record<string, unknown>

function stringOf(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  throw new Error(`交付记录字段 ${key} 损坏`)
}

function nullableString(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error(`交付记录字段 ${key} 损坏`)
}

function dateOf(row: Row, key: string): Date {
  const value = row[key]
  const date = value instanceof Date ? value : new Date(String(value))
  if (Number.isNaN(date.getTime())) throw new Error(`交付记录时间字段 ${key} 损坏`)
  return date
}

function nullableDate(row: Row, key: string): Date | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  return dateOf(row, key)
}

function numberField(row: Row, key: string): number {
  const value = row[key]
  const parsed = typeof value === 'bigint' ? Number(value) : typeof value === 'number' ? value : NaN
  if (!Number.isSafeInteger(parsed)) throw new Error(`交付记录字段 ${key} 损坏`)
  return parsed
}

function workbenchOf(row: Row): DeliveryWorkbench {
  const value = row.workbench
  if (value === 'ic' || value === 'cy' || value === 'jm') return value
  throw new Error('交付记录工作台字段损坏')
}

function archiveStatusOf(row: Row): DeliveryStatus {
  const value = row.status
  if (value === 'archiving' || value === 'partial_failure' || value === 'complete') return value
  throw new Error('交付归档状态字段损坏')
}

function itemStatusOf(row: Row): DeliveryItemStatus {
  const value = row.status
  if (value === 'pending' || value === 'uploaded' || value === 'failed') return value
  throw new Error('交付项状态字段损坏')
}

export function archiveOf(row: Row): DeliveryArchiveRecord {
  return {
    id: stringOf(row, 'id'),
    workspaceId: stringOf(row, 'workspaceId'),
    ownerNamespace: stringOf(row, 'ownerNamespace'),
    workbench: workbenchOf(row),
    projectId: stringOf(row, 'projectId'),
    archiveDate: stringOf(row, 'archiveDate'),
    archiveKey: nullableString(row, 'archiveKey'),
    requestHash: stringOf(row, 'requestHash'),
    status: archiveStatusOf(row),
    createdByUserId: stringOf(row, 'createdByUserId'),
    manifest: row.manifest ?? null,
    manifestSha256: nullableString(row, 'manifestSha256'),
    generatedAt: nullableDate(row, 'generatedAt'),
    createdAt: dateOf(row, 'createdAt'),
    updatedAt: dateOf(row, 'updatedAt'),
  }
}

function contentOf(row: Row): Buffer | null {
  const value = row.content
  if (value === null || value === undefined) return null
  if (value instanceof Uint8Array) return Buffer.from(value)
  throw new Error('交付项内容字段损坏')
}

export function itemOf(row: Row): DeliveryItemRecord {
  return {
    id: stringOf(row, 'id'),
    archiveId: stringOf(row, 'archiveId'),
    workspaceId: stringOf(row, 'workspaceId'),
    ownerNamespace: stringOf(row, 'ownerNamespace'),
    workbench: workbenchOf(row),
    projectId: stringOf(row, 'projectId'),
    position: numberField(row, 'position'),
    itemKey: stringOf(row, 'itemKey'),
    kind: stringOf(row, 'kind') as DeliveryItemKind,
    fileName: stringOf(row, 'fileName'),
    contentType: stringOf(row, 'contentType'),
    byteSize: numberField(row, 'byteSize'),
    sha256: stringOf(row, 'sha256'),
    content: contentOf(row),
    status: itemStatusOf(row),
    platformVersionId: nullableString(row, 'platformVersionId'),
    attempts: numberField(row, 'attempts'),
    lastErrorCode: nullableString(row, 'lastErrorCode'),
    createdAt: dateOf(row, 'createdAt'),
    updatedAt: dateOf(row, 'updatedAt'),
  }
}

export function grantOf(row: Row): DeliveryGrantRecord {
  return {
    id: stringOf(row, 'id'),
    archiveId: stringOf(row, 'archiveId'),
    itemId: stringOf(row, 'itemId'),
    workspaceId: stringOf(row, 'workspaceId'),
    ownerNamespace: stringOf(row, 'ownerNamespace'),
    workbench: workbenchOf(row),
    projectId: stringOf(row, 'projectId'),
    platformVersionId: stringOf(row, 'platformVersionId'),
    expiresAt: dateOf(row, 'expiresAt'),
    createdByUserId: stringOf(row, 'createdByUserId'),
    renewedFromGrantId: nullableString(row, 'renewedFromGrantId'),
    createdAt: dateOf(row, 'createdAt'),
  }
}

export function scopeWhere(scope: DeliveryScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}
