import type { LibraryCategory, LibraryKind, LibraryPurpose } from './categories.ts'
import type {
  LibraryItemRecord,
  LibraryJobRecord,
  LibraryJobStatus,
  LibraryScope,
  LibraryShotRecord,
} from './types.ts'

export type Row = Record<string, unknown>

export type NewLibraryItem = Omit<LibraryItemRecord, 'createdAt' | 'updatedAt'>

function fail(field: string): never {
  throw new Error(`素材库记录字段 ${field} 损坏`)
}

function text(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  throw fail(key)
}

function optionalText(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw fail(key)
}

function numberField(row: Row, key: string): number {
  const value = row[key]
  const parsed = typeof value === 'number' ? value : typeof value === 'bigint' ? Number(value) : NaN
  if (Number.isFinite(parsed)) return parsed
  throw fail(key)
}

function optionalNumber(row: Row, key: string): number | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  return numberField(row, key)
}

function booleanField(row: Row, key: string): boolean {
  const value = row[key]
  if (typeof value === 'boolean') return value
  throw fail(key)
}

function dateField(row: Row, key: string): string {
  const value = row[key]
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString()
  if (typeof value === 'string') return value
  throw fail(key)
}

function optionalDate(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  return dateField(row, key)
}

function scopeOf(row: Row): LibraryScope {
  const workbench = text(row, 'workbench')
  if (workbench !== 'cy') throw fail('workbench')
  return {
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench,
    projectId: text(row, 'projectId'),
  }
}

function shotField(value: unknown): LibraryShotRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw fail('shots')
  const shot = value as Row
  return {
    ...(typeof shot.versionId === 'string' ? { versionId: shot.versionId } : {}),
    scene: numberField(shot, 'scene'),
    itemId: text(shot, 'itemId'),
    takeKey: text(shot, 'takeKey'),
    category: text(shot, 'category'),
    tag: text(shot, 'tag'),
    label: text(shot, 'label'),
    startSeconds: numberField(shot, 'startSeconds'),
    durationFrames: numberField(shot, 'durationFrames'),
    intro: booleanField(shot, 'intro'),
  }
}

function shotsField(value: unknown): LibraryShotRecord[] {
  if (!Array.isArray(value)) throw fail('shots')
  return value.map(shotField)
}

function jobStatus(value: string): LibraryJobStatus {
  if (value === 'pending' || value === 'committed' || value === 'cancelled' || value === 'expired') {
    return value
  }
  throw fail('status')
}

export function libraryItemRecord(row: Row): LibraryItemRecord {
  return {
    id: text(row, 'id'),
    scope: scopeOf(row),
    relativePath: text(row, 'relativePath'),
    fileName: text(row, 'fileName'),
    kind: text(row, 'kind') as LibraryKind,
    category: text(row, 'category') as LibraryCategory,
    purpose: text(row, 'purpose') as LibraryPurpose,
    bookId: optionalText(row, 'bookId'),
    sha256: text(row, 'sha256'),
    byteSize: numberField(row, 'byteSize'),
    contentType: text(row, 'contentType'),
    takeKey: text(row, 'takeKey'),
    durationMs: optionalNumber(row, 'durationMs'),
    width: optionalNumber(row, 'width'),
    height: optionalNumber(row, 'height'),
    corrupt: booleanField(row, 'corrupt'),
    asset: {
      assetId: text(row, 'assetId'),
      versionLinkId: text(row, 'versionLinkId'),
      versionId: text(row, 'versionId'),
      referenceId: text(row, 'referenceId'),
    },
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: dateField(row, 'createdAt'),
    updatedAt: dateField(row, 'updatedAt'),
  }
}

export function libraryJobRecord(row: Row): LibraryJobRecord {
  return {
    id: text(row, 'id'),
    scope: scopeOf(row),
    bookId: text(row, 'bookId'),
    batchId: text(row, 'batchId'),
    status: jobStatus(text(row, 'status')),
    ownerInstanceId: text(row, 'ownerInstanceId'),
    shots: shotsField(row.shots),
    leaseExpiresAt: dateField(row, 'leaseExpiresAt'),
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: dateField(row, 'createdAt'),
    updatedAt: dateField(row, 'updatedAt'),
    committedAt: optionalDate(row, 'committedAt'),
    cancelledAt: optionalDate(row, 'cancelledAt'),
  }
}

export function itemCreateRow(input: NewLibraryItem, now: Date): Row {
  return {
    id: input.id,
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    workbench: input.scope.workbench,
    projectId: input.scope.projectId,
    createdByUserId: input.createdByUserId,
    createdAt: now,
    ...itemUpdateRow(input, now),
  }
}

export function itemUpdateRow(input: NewLibraryItem, now: Date): Row {
  return {
    relativePath: input.relativePath,
    fileName: input.fileName,
    kind: input.kind,
    category: input.category,
    purpose: input.purpose,
    bookId: input.bookId,
    sha256: input.sha256,
    byteSize: BigInt(input.byteSize),
    contentType: input.contentType,
    takeKey: input.takeKey,
    durationMs: input.durationMs,
    width: input.width,
    height: input.height,
    corrupt: input.corrupt,
    assetId: input.asset.assetId,
    versionLinkId: input.asset.versionLinkId,
    versionId: input.asset.versionId,
    referenceId: input.asset.referenceId,
    updatedAt: now,
  }
}

export function jobCreateRow(input: {
  id: string
  scope: LibraryScope
  bookId: string
  batchId: string
  ownerInstanceId: string
  shots: readonly LibraryShotRecord[]
  leaseExpiresAt: Date
  createdByUserId: string
  now: Date
}): Row {
  return {
    id: input.id,
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    workbench: input.scope.workbench,
    projectId: input.scope.projectId,
    bookId: input.bookId,
    batchId: input.batchId,
    status: 'pending',
    ownerInstanceId: input.ownerInstanceId,
    shots: input.shots,
    leaseExpiresAt: input.leaseExpiresAt,
    createdByUserId: input.createdByUserId,
    createdAt: input.now,
    updatedAt: input.now,
    committedAt: null,
    cancelledAt: null,
  }
}
