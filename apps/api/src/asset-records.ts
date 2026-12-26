export type AssetRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  projectId: string | null
  name: string
  category: string
  purpose: string
  status: string
  currentVersionLinkId: string | null
  createdAt: string
  updatedAt: string
}

export type UploadIntentRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  projectId: string
  workbench: string
  createdByUserId: string
  fileName: string
  contentType: string
  byteSize: number
  status: string
  assetId: string | null
  platformVersionId: string | null
  createdAt: string
  updatedAt: string
}

export type VersionLinkRecord = {
  id: string
  assetId: string
  workspaceId: string
  ownerNamespace: string
  platformVersionId: string
  platformUploadId: string | null
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  versionNumber: number
  createdAt: string
}

export type ReferenceRecord = {
  id: string
  assetId: string
  versionLinkId: string
  platformVersionId: string
  projectId: string
  workspaceId: string
  ownerNamespace: string
  holderId: string
  state: string
  createdAt: string
  updatedAt: string
}

export type OutboxLeaseFence = {
  readonly owner: string
  readonly token: string | null
}

export type HoldOutboxRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  platformVersionId: string
  holderId: string
  operation: string
  status: string
  attempts: number
  maxAttempts: number
  leaseOwner: string | null
  leaseToken: string | null
  leaseExpiresAt: string | null
  nextAttemptAt: string | null
  lastErrorCode: string | null
  deadLetteredAt: string | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

type Row = Record<string, unknown>

export function rowText(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'bigint') return String(value)
  return ''
}

export function rowOptionalText(row: Row, key: string): string | null {
  const value = row[key]
  return typeof value === 'string' ? value : null
}

export function rowNumber(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string' && value.length > 0) return Number(value)
  return 0
}

export function rowDate(row: Row, key: string): string {
  const value = row[key]
  if (value instanceof Date) return value.toISOString()
  return typeof value === 'string' ? value : ''
}

export function rowOptionalDate(row: Row, key: string): string | null {
  const value = row[key]
  if (value instanceof Date) return value.toISOString()
  return typeof value === 'string' ? value : null
}

export function toAssetRecord(row: Row): AssetRecord {
  return {
    id: rowText(row, 'id'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    projectId: rowOptionalText(row, 'projectId'),
    name: rowText(row, 'name'),
    category: rowText(row, 'category'),
    purpose: rowText(row, 'purpose'),
    status: rowText(row, 'status'),
    currentVersionLinkId: rowOptionalText(row, 'currentVersionLinkId'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
  }
}

export function toUploadIntentRecord(row: Row): UploadIntentRecord {
  return {
    id: rowText(row, 'id'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    projectId: rowText(row, 'projectId'),
    workbench: rowText(row, 'workbench'),
    createdByUserId: rowText(row, 'createdByUserId'),
    fileName: rowText(row, 'fileName'),
    contentType: rowText(row, 'contentType'),
    byteSize: rowNumber(row, 'byteSize'),
    status: rowText(row, 'status'),
    assetId: rowOptionalText(row, 'assetId'),
    platformVersionId: rowOptionalText(row, 'platformVersionId'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
  }
}

export function toVersionLinkRecord(row: Row): VersionLinkRecord {
  return {
    id: rowText(row, 'id'),
    assetId: rowText(row, 'assetId'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    platformVersionId: rowText(row, 'platformVersionId'),
    platformUploadId: rowOptionalText(row, 'platformUploadId'),
    sha256: rowText(row, 'sha256'),
    byteSize: rowNumber(row, 'byteSize'),
    contentType: rowText(row, 'contentType'),
    fileName: rowText(row, 'fileName'),
    versionNumber: rowNumber(row, 'versionNumber'),
    createdAt: rowDate(row, 'createdAt'),
  }
}

export function toReferenceRecord(row: Row): ReferenceRecord {
  return {
    id: rowText(row, 'id'),
    assetId: rowText(row, 'assetId'),
    versionLinkId: rowText(row, 'versionLinkId'),
    platformVersionId: rowText(row, 'platformVersionId'),
    projectId: rowText(row, 'projectId'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    holderId: rowText(row, 'holderId'),
    state: rowText(row, 'state'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
  }
}

export function toHoldOutboxRecord(row: Row): HoldOutboxRecord {
  return {
    id: rowText(row, 'id'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    platformVersionId: rowText(row, 'platformVersionId'),
    holderId: rowText(row, 'holderId'),
    operation: rowText(row, 'operation'),
    status: rowText(row, 'status'),
    attempts: rowNumber(row, 'attempts'),
    maxAttempts: rowNumber(row, 'maxAttempts') || 3,
    leaseOwner: rowOptionalText(row, 'leaseOwner'),
    leaseToken: rowOptionalText(row, 'leaseToken'),
    leaseExpiresAt: rowOptionalDate(row, 'leaseExpiresAt'),
    nextAttemptAt: rowOptionalDate(row, 'nextAttemptAt'),
    lastErrorCode: rowOptionalText(row, 'lastErrorCode'),
    deadLetteredAt: rowOptionalDate(row, 'deadLetteredAt'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
    completedAt: rowOptionalDate(row, 'completedAt'),
  }
}

export const ASSET_CATEGORIES = ['image', 'video', 'audio', 'document', 'other'] as const
export const ASSET_PURPOSES = ['reference', 'source', 'cover', 'output'] as const

export function isAssetCategory(value: unknown): value is (typeof ASSET_CATEGORIES)[number] {
  return typeof value === 'string' && (ASSET_CATEGORIES as readonly string[]).includes(value)
}

export function isAssetPurpose(value: unknown): value is (typeof ASSET_PURPOSES)[number] {
  return typeof value === 'string' && (ASSET_PURPOSES as readonly string[]).includes(value)
}

export function isSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
}

export function isPositiveSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export function referenceHolderId(referenceId: string): string {
  return `ref:${referenceId}`
}

export function assetLibraryHolderId(assetId: string): string {
  return `asset:${assetId}`
}
