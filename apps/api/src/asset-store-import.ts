import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import {
  toAssetRecord,
  toVersionLinkRecord,
  type AssetRecord,
  type HoldOutboxRecord,
  type VersionLinkRecord,
} from './asset-records.ts'
import { AssetStoreConflictError, insertOutbox, insertVersionLink } from './asset-store-tx.ts'
import type { OutboxInput, OutboxLeaseInput, StoreInput } from './asset-store-types.ts'

type ImportNewAssetReference = {
  pendingHold?: boolean
  referenceId: string
  holderId: string
  projectId: string
}

export type ImportNewAssetInput = StoreInput & {
  assetId: string
  projectId: string
  name: string
  category: string
  purpose: string
  linkId: string
  platformVersionId: string
  platformUploadId: string | null
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  references: ImportNewAssetReference[]
}

export type ImportReusedReferenceInput = StoreInput & {
  referenceId: string
  holderId: string
  projectId: string
  assetId: string
  versionLinkId: string
  platformVersionId: string
}

export type ImportAssetRegistration = {
  assets: ImportNewAssetInput[]
  reusedReferences: ImportReusedReferenceInput[]
}

export type ImportAssetCleanup = StoreInput & {
  release?: Pick<OutboxInput, 'id' | 'holderId' | 'platformVersionId'>
  referenceIds: string[]
  linkIds: string[]
  assetIds: string[]
}

function normalizedMime(value: string): string {
  return value.split(';')[0]?.trim().toLowerCase() ?? ''
}

async function reusableForLink(
  assetsClient: ConnectedBusinessClient,
  link: VersionLinkRecord,
  workspaceId: string,
  ownerNamespace: string,
  contentType: string,
): Promise<{ asset: AssetRecord; link: VersionLinkRecord } | null> {
  if (normalizedMime(link.contentType) !== contentType) return null
  const row = await assetsClient.asset.findFirst({
    where: { id: link.assetId, workspaceId, ownerNamespace, status: 'active' },
  })
  if (!row) return null
  const asset = toAssetRecord(row)
  if (asset.currentVersionLinkId !== link.id) return null
  return { asset, link }
}

async function createAssetRow(
  transaction: BusinessModels,
  input: ImportNewAssetInput,
  now: Date,
): Promise<void> {
  await transaction.asset.create({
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
}

async function createReferenceRow(
  transaction: BusinessModels,
  input: ImportReusedReferenceInput,
  now: Date,
  pendingHold = false,
): Promise<void> {
  await transaction.assetReference.create({
    data: {
      id: input.referenceId,
      assetId: input.assetId,
      versionLinkId: input.versionLinkId,
      platformVersionId: input.platformVersionId,
      projectId: input.projectId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      holderId: input.holderId,
      state: pendingHold ? 'pending_hold' : 'active',
      createdAt: now,
      updatedAt: now,
    },
  })
}

async function registerImportedAssets(
  assetsClient: ConnectedBusinessClient,
  input: ImportAssetRegistration,
): Promise<void> {
  try {
    await assetsClient.$transaction(async (transaction) => {
      const now = new Date()
      for (const asset of input.assets) {
        await createAssetRow(transaction, asset, now)
        await insertVersionLink(
          transaction,
          {
            workspaceId: asset.workspaceId,
            ownerNamespace: asset.ownerNamespace,
            linkId: asset.linkId,
            assetId: asset.assetId,
            uploadId: asset.platformUploadId,
            platformVersionId: asset.platformVersionId,
            sha256: asset.sha256,
            byteSize: asset.byteSize,
            contentType: asset.contentType,
            fileName: asset.fileName,
            versionNumber: 1,
          },
          now,
        )
        for (const reference of asset.references) {
          await createReferenceRow(
            transaction,
            {
              workspaceId: asset.workspaceId,
              ownerNamespace: asset.ownerNamespace,
              referenceId: reference.referenceId,
              holderId: reference.holderId,
              projectId: reference.projectId,
              assetId: asset.assetId,
              versionLinkId: asset.linkId,
              platformVersionId: asset.platformVersionId,
            },
            now,
            reference.pendingHold,
          )
        }
      }
      for (const reference of input.reusedReferences) {
        await createReferenceRow(transaction, reference, now)
      }
    })
  } catch (error) {
    if ((error as { code?: unknown }).code === 'P2002') {
      throw new AssetStoreConflictError('imported asset identity already exists')
    }
    throw error
  }
}

async function deleteImportedAssets(
  assetsClient: ConnectedBusinessClient,
  input: ImportAssetCleanup,
): Promise<void> {
  await assetsClient.$transaction(async (transaction) => {
    const scope = { workspaceId: input.workspaceId, ownerNamespace: input.ownerNamespace }
    if (input.release) await insertOutbox(transaction, { ...scope, ...input.release })
    if (input.referenceIds.length > 0) {
      await transaction.assetReference.deleteMany({ where: { ...scope, id: { in: input.referenceIds } } })
    }
    if (input.linkIds.length > 0) {
      await transaction.assetVersionLink.deleteMany({ where: { ...scope, id: { in: input.linkIds } } })
    }
    if (input.assetIds.length > 0) {
      await transaction.asset.deleteMany({ where: { ...scope, id: { in: input.assetIds } } })
    }
  })
}

export function importAssetStoreOperations(assetsClient: ConnectedBusinessClient) {
  return {
    async findReusableImportVersion(
      sha256: string,
      contentType: string,
      workspaceId: string,
      ownerNamespace: string,
    ): Promise<{ asset: AssetRecord; link: VersionLinkRecord } | null> {
      const normalized = normalizedMime(contentType)
      const rows = await assetsClient.assetVersionLink.findMany({
        where: { workspaceId, ownerNamespace, sha256 },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
      for (const row of rows) {
        const link = toVersionLinkRecord(row)
        const reusable = await reusableForLink(assetsClient, link, workspaceId, ownerNamespace, normalized)
        if (reusable !== null) return reusable
      }
      return null
    },

    registerImportedAssets: (input: ImportAssetRegistration) => registerImportedAssets(assetsClient, input),

    deleteImportedAssets: (input: ImportAssetCleanup) => deleteImportedAssets(assetsClient, input),

    enqueueReleaseOutbox: (input: OutboxInput, lease?: OutboxLeaseInput): Promise<HoldOutboxRecord> =>
      insertOutbox(assetsClient, input, lease),
  }
}
