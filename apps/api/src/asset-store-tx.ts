import type { BusinessModels } from '@optisensus/database'
import {
  toAssetRecord,
  toHoldOutboxRecord,
  toReferenceRecord,
  toVersionLinkRecord,
  type AssetRecord,
  type HoldOutboxRecord,
  type ReferenceRecord,
  type VersionLinkRecord,
} from './asset-records.js'
import type {
  CreateAssetCompleteInput,
  OutboxInput,
  OutboxLeaseInput,
  ReferenceKey,
  StoreInput,
} from './asset-store-types.js'

export type VersionLinkInput = StoreInput & {
  linkId: string
  assetId: string
  uploadId: string | null
  platformVersionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  versionNumber: number
}

export async function selectAsset(
  transaction: BusinessModels,
  id: string,
  workspaceId: string,
  ownerNamespace: string,
): Promise<AssetRecord | null> {
  const row = await transaction.asset.findFirst({ where: { id, workspaceId, ownerNamespace } })
  return row ? toAssetRecord(row) : null
}

export async function selectReference(
  transaction: BusinessModels,
  key: ReferenceKey,
): Promise<ReferenceRecord | null> {
  const row = await transaction.assetReference.findFirst({
    where: {
      id: key.referenceId,
      projectId: key.projectId,
      assetId: key.assetId,
      workspaceId: key.workspaceId,
      ownerNamespace: key.ownerNamespace,
    },
  })
  return row ? toReferenceRecord(row) : null
}

export async function insertOutbox(
  transaction: BusinessModels,
  input: OutboxInput,
  lease?: OutboxLeaseInput,
): Promise<HoldOutboxRecord> {
  const now = new Date()
  const row = await transaction.assetHoldOutbox.create({
    data: {
      id: input.id,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      platformVersionId: input.platformVersionId,
      holderId: input.holderId,
      operation: input.operation ?? 'release',
      status: 'pending',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      leaseOwner: lease?.owner ?? null,
      leaseToken: lease?.token ?? null,
      leaseExpiresAt: lease?.expiresAt ?? null,
    },
  })
  return toHoldOutboxRecord(row)
}

export async function markIntentRegistered(
  transaction: BusinessModels,
  input: StoreInput & { uploadId: string; projectId: string; assetId: string; platformVersionId: string },
  now: Date,
): Promise<void> {
  const registered = await transaction.assetUploadIntent.updateMany({
    where: {
      id: input.uploadId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      projectId: input.projectId,
      status: 'pending',
    },
    data: {
      status: 'registered',
      assetId: input.assetId,
      platformVersionId: input.platformVersionId,
      updatedAt: now,
    },
  })
  if (registered.count !== 1) throw new AssetStoreConflictError('upload intent already registered')
}

export class AssetStoreConflictError extends Error {
  override readonly name = 'AssetStoreConflict'
}

export async function insertVersionLink(
  transaction: BusinessModels,
  input: VersionLinkInput,
  now: Date,
): Promise<VersionLinkRecord> {
  const row = await transaction.assetVersionLink.create({
    data: {
      id: input.linkId,
      assetId: input.assetId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      platformVersionId: input.platformVersionId,
      platformUploadId: input.uploadId,
      sha256: input.sha256,
      byteSize: BigInt(input.byteSize),
      contentType: input.contentType,
      fileName: input.fileName,
      versionNumber: input.versionNumber,
      createdAt: now,
    },
  })
  return toVersionLinkRecord(row)
}

export async function insertAsset(
  transaction: BusinessModels,
  input: CreateAssetCompleteInput,
  now: Date,
): Promise<AssetRecord> {
  const row = await transaction.asset.create({
    data: {
      id: input.assetId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      projectId: input.projectId,
      name: input.name,
      category: input.category,
      purpose: input.purpose,
      status: 'active',
      currentVersionLinkId: input.linkId,
      createdAt: now,
      updatedAt: now,
    },
  })
  return toAssetRecord(row)
}

export async function insertReference(
  transaction: BusinessModels,
  input: CreateAssetCompleteInput,
  now: Date,
): Promise<ReferenceRecord> {
  const row = await transaction.assetReference.create({
    data: {
      id: input.referenceId,
      assetId: input.assetId,
      versionLinkId: input.linkId,
      platformVersionId: input.platformVersionId,
      projectId: input.projectId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      holderId: input.holderId,
      state: 'active',
      createdAt: now,
      updatedAt: now,
    },
  })
  return toReferenceRecord(row)
}
