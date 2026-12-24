import type { ConnectedBusinessClient } from '@optisensus/database'
import {
  toUploadIntentRecord,
  type AssetRecord,
  type HoldOutboxRecord,
  type ReferenceRecord,
  type UploadIntentRecord,
  type VersionLinkRecord,
} from './asset-records.js'
import {
  AssetStoreConflictError,
  insertAsset,
  insertOutbox,
  insertReference,
  insertVersionLink,
  markIntentRegistered,
} from './asset-store-tx.js'
import type { AddVersionCompleteInput, CreateAssetCompleteInput, StoreInput } from './asset-store-types.js'

async function createAssetComplete(
  assetsClient: ConnectedBusinessClient,
  input: CreateAssetCompleteInput,
): Promise<{ asset: AssetRecord; link: VersionLinkRecord; reference: ReferenceRecord }> {
  return assetsClient.$transaction(async (transaction) => {
    const now = new Date()
    await markIntentRegistered(transaction, input, now)
    const asset = await insertAsset(transaction, input, now)
    const link = await insertVersionLink(transaction, { ...input, versionNumber: 1 }, now)
    const reference = await insertReference(transaction, input, now)
    return { asset, link, reference }
  })
}

async function addVersionComplete(
  assetsClient: ConnectedBusinessClient,
  input: AddVersionCompleteInput,
): Promise<{ link: VersionLinkRecord; outbox: HoldOutboxRecord }> {
  return assetsClient.$transaction(async (transaction) => {
    const now = new Date()
    await markIntentRegistered(transaction, input, now)
    const switched = await transaction.asset.updateMany({
      where: {
        id: input.assetId,
        workspaceId: input.workspaceId,
        ownerNamespace: input.ownerNamespace,
        status: 'active',
        currentVersionLinkId: input.expectedCurrentLinkId,
      },
      data: { currentVersionLinkId: input.linkId, updatedAt: now },
    })
    if (switched.count !== 1) throw new AssetStoreConflictError('asset changed concurrently')
    const link = await insertVersionLink(transaction, input, now)
    const outbox = await insertOutbox(transaction, {
      id: input.releaseOutboxId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      platformVersionId: input.oldPlatformVersionId,
      holderId: input.libraryHolderId,
    })
    return { link, outbox }
  })
}

async function deletePendingUploadIntent(
  assetsClient: ConnectedBusinessClient,
  input: StoreInput & { id: string; projectId: string },
): Promise<void> {
  await assetsClient.assetUploadIntent.deleteMany({
    where: {
      id: input.id,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      projectId: input.projectId,
      status: 'pending',
    },
  })
}

export function uploadStoreOperations(assetsClient: ConnectedBusinessClient) {
  return {
    async createUploadIntent(
      input: StoreInput & {
        id: string
        projectId: string
        workbench: string
        createdByUserId: string
        fileName: string
        contentType: string
        byteSize: number
      },
    ): Promise<UploadIntentRecord> {
      const now = new Date()
      const row = await assetsClient.assetUploadIntent.create({
        data: {
          id: input.id,
          workspaceId: input.workspaceId,
          ownerNamespace: input.ownerNamespace,
          projectId: input.projectId,
          workbench: input.workbench,
          createdByUserId: input.createdByUserId,
          fileName: input.fileName,
          contentType: input.contentType,
          byteSize: BigInt(input.byteSize),
          status: 'pending',
          assetId: null,
          platformVersionId: null,
          createdAt: now,
          updatedAt: now,
        },
      })
      return toUploadIntentRecord(row)
    },

    async uploadIntentFor(
      projectId: string,
      uploadId: string,
      workspaceId: string,
      ownerNamespace: string,
    ): Promise<UploadIntentRecord | null> {
      const row = await assetsClient.assetUploadIntent.findFirst({
        where: { id: uploadId, projectId, workspaceId, ownerNamespace },
      })
      return row ? toUploadIntentRecord(row) : null
    },

    deletePendingUploadIntent: (input: StoreInput & { id: string; projectId: string }) =>
      deletePendingUploadIntent(assetsClient, input),

    createAssetComplete: (input: CreateAssetCompleteInput) => createAssetComplete(assetsClient, input),
    addVersionComplete: (input: AddVersionCompleteInput) => addVersionComplete(assetsClient, input),
  }
}
