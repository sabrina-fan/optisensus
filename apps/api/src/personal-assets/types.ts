export type PersonalAssetKind = 'text' | 'image' | 'video' | 'audio' | 'model'

export type PersonalAssetScope = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  workbench: 'ic'
}

export type PersonalAssetContext = PersonalAssetScope & { canWrite: boolean }

export type PersonalAssetReferenceRecord = {
  id: string
  entryId: string
  target: string
  state: string
  assetVersionId: string | null
  holderId: string
  generation: number
  createdAt: string
  updatedAt: string
}

export type PersonalAssetFileRecord = {
  assetVersionId: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  width: number | null
  height: number | null
  durationMs: number | null
  platformUploadId: string | null
  createdAt: string
  updatedAt: string
}

type PersonalAssetFileInput = {
  versionRecordId: string
  assetVersionId: string
  platformUploadId: string | null
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  width: number | null
  height: number | null
  durationMs: number | null
}

export type PersonalAssetRecord = {
  id: string
  kind: PersonalAssetKind
  title: string
  content: string | null
  assetVersionId: string | null
  tags: string[]
  category: string | null
  source: string | null
  metadata: Record<string, unknown> | null
  status: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  file: PersonalAssetFileRecord | null
  references: PersonalAssetReferenceRecord[]
}

export type PersonalAssetReceipt = {
  receiptId: string | null
  revision: number
  digest: string
  entryCount: number
  savedAt: string | null
}

export type PersonalAssetSyncStateRecord = {
  id: string
  revision: number
  digest: string
  entryCount: number
  receiptId: string | null
  savedAt: string | null
}

export type PersonalAssetHoldOutboxRecord = {
  id: string
  platformVersionId: string
  holderId: string
  leaseOwner?: string | null
  leaseToken?: string | null
}

export type PersonalAssetEntryWrite = {
  entryId: string
  kind: PersonalAssetKind
  title: string
  content: string | null
  tags: string[]
  category: string | null
  source: string | null
  metadata: Record<string, unknown> | null
  file: PersonalAssetFileInput | null
}

export type PersonalAssetEntryPatch = {
  title?: string
  content?: string
  tags?: string[]
  category?: string | null
  source?: string | null
  metadata?: Record<string, unknown> | null
}

export type PersonalAssetEntryFilter = {
  kind?: PersonalAssetKind
  category?: string
  tag?: string
  keyword?: string
}

export type PersonalAssetReferenceInput = {
  reservation: { outboxId: string; owner: string; token: string } | null
  canvasId: string
  canvasVersion: number
  nodeId: string
  referenceId: string
  entryId: string
  target: string
  assetVersionId: string | null
  holderId: string
  generation: number
}

export type PersonalAssetUploadedFile = {
  assetVersionId: string
  platformUploadId: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  width: number | null
  height: number | null
  durationMs: number | null
}

export type PersonalAssetPackageFile = {
  storageKey: string
  path: string
  mimeType: string
  bytes: number
}
