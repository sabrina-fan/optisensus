import type {
  PersonalAssetFileRecord,
  PersonalAssetHoldOutboxRecord,
  PersonalAssetKind,
  PersonalAssetReceipt,
  PersonalAssetRecord,
  PersonalAssetReferenceRecord,
  PersonalAssetScope,
  PersonalAssetSyncStateRecord,
} from './types.js'

type Row = Record<string, unknown>

function text(row: Row, key: string): string {
  const value = row[key]
  return typeof value === 'string' ? value : ''
}

function optionalText(row: Row, key: string): string | null {
  const value = row[key]
  return typeof value === 'string' ? value : null
}

function numberValue(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string' && value.length > 0) return Number(value)
  return 0
}

function optionalNumber(row: Row, key: string): number | null {
  const value = row[key]
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string' && value.length > 0) return Number(value)
  return null
}

function dateText(row: Row, key: string): string {
  const value = row[key]
  if (value instanceof Date) return value.toISOString()
  return typeof value === 'string' ? value : ''
}

function optionalDateText(row: Row, key: string): string | null {
  const value = row[key]
  if (value instanceof Date) return value.toISOString()
  return typeof value === 'string' ? value : null
}

function tagsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

function metadataOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function scopeWhere(scope: PersonalAssetScope): Record<string, string> {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    userId: scope.userId,
  }
}

export function toFileRecord(row: Row): PersonalAssetFileRecord {
  return {
    assetVersionId: text(row, 'assetVersionId'),
    fileName: text(row, 'fileName'),
    contentType: text(row, 'contentType'),
    byteSize: numberValue(row, 'byteSize'),
    sha256: text(row, 'sha256'),
    width: optionalNumber(row, 'width'),
    height: optionalNumber(row, 'height'),
    durationMs: optionalNumber(row, 'durationMs'),
    platformUploadId: optionalText(row, 'platformUploadId'),
    createdAt: dateText(row, 'createdAt'),
    updatedAt: dateText(row, 'updatedAt'),
  }
}

export function toReferenceRecord(row: Row): PersonalAssetReferenceRecord {
  return {
    id: text(row, 'id'),
    entryId: text(row, 'entryId'),
    target: text(row, 'target'),
    state: text(row, 'state'),
    assetVersionId: optionalText(row, 'assetVersionId'),
    holderId: text(row, 'holderId'),
    generation: Math.max(1, numberValue(row, 'generation')),
    createdAt: dateText(row, 'createdAt'),
    updatedAt: dateText(row, 'updatedAt'),
  }
}

export function toEntryRecord(
  row: Row,
  file: PersonalAssetFileRecord | null,
  references: PersonalAssetReferenceRecord[],
): PersonalAssetRecord {
  return {
    id: text(row, 'id'),
    kind: text(row, 'kind') as PersonalAssetKind,
    title: text(row, 'title'),
    content: optionalText(row, 'content'),
    assetVersionId: optionalText(row, 'assetVersionId'),
    tags: tagsOf(row.tags),
    category: optionalText(row, 'category'),
    source: optionalText(row, 'source'),
    metadata: metadataOf(row.metadata),
    status: text(row, 'status'),
    createdAt: dateText(row, 'createdAt'),
    updatedAt: dateText(row, 'updatedAt'),
    deletedAt: optionalDateText(row, 'deletedAt'),
    file,
    references,
  }
}

export function toStateRecord(row: Row): PersonalAssetSyncStateRecord {
  return {
    id: text(row, 'id'),
    revision: numberValue(row, 'revision'),
    digest: text(row, 'digest'),
    entryCount: numberValue(row, 'entryCount'),
    receiptId: optionalText(row, 'receiptId'),
    savedAt: optionalDateText(row, 'savedAt'),
  }
}

export function toOutboxRecord(row: Row): PersonalAssetHoldOutboxRecord {
  return {
    id: text(row, 'id'),
    platformVersionId: text(row, 'platformVersionId'),
    holderId: text(row, 'holderId'),
    leaseOwner: optionalText(row, 'leaseOwner'),
    leaseToken: optionalText(row, 'leaseToken'),
  }
}

export function receiptOfState(
  state: PersonalAssetSyncStateRecord | null,
  digest: string,
  entryCount: number,
): PersonalAssetReceipt {
  if (!state) return { receiptId: null, revision: 0, digest, entryCount, savedAt: null }
  return {
    receiptId: state.receiptId,
    revision: state.revision,
    digest,
    entryCount,
    savedAt: state.savedAt,
  }
}
