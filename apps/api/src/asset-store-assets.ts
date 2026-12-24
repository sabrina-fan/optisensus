import type { ConnectedBusinessClient } from '@optisensus/database'
import {
  toAssetRecord,
  toVersionLinkRecord,
  type AssetRecord,
  type HoldOutboxRecord,
  type VersionLinkRecord,
} from './asset-records.js'
import { insertOutbox, selectAsset } from './asset-store-tx.js'
import type { StoreInput } from './asset-store-types.js'

async function assetsForProject(
  assetsClient: ConnectedBusinessClient,
  projectId: string,
  workspaceId: string,
  ownerNamespace: string,
): Promise<AssetRecord[]> {
  const refs = await assetsClient.assetReference.findMany({
    where: { projectId, workspaceId, ownerNamespace },
  })
  const referencedIds = refs.map((row) => String(row.assetId))
  const rows = await assetsClient.asset.findMany({
    where: {
      workspaceId,
      ownerNamespace,
      status: 'active',
      OR: [{ projectId }, { id: { in: referencedIds } }],
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toAssetRecord)
}

async function updateAssetMetadata(
  assetsClient: ConnectedBusinessClient,
  assetId: string,
  workspaceId: string,
  ownerNamespace: string,
  patch: { name?: string; category?: string; purpose?: string },
): Promise<AssetRecord | null> {
  const updated = await assetsClient.asset.updateMany({
    where: { id: assetId, workspaceId, ownerNamespace },
    data: { ...patch, updatedAt: new Date() },
  })
  if (updated.count === 0) return null
  return selectAsset(assetsClient, assetId, workspaceId, ownerNamespace)
}

async function markAssetDeleted(
  assetsClient: ConnectedBusinessClient,
  input: StoreInput & {
    assetId: string
    expectedCurrentLinkId: string | null
    outboxId: string
    platformVersionId: string
    holderId: string
  },
): Promise<{ outbox: HoldOutboxRecord } | null> {
  return assetsClient.$transaction(async (transaction) => {
    const now = new Date()
    const updated = await transaction.asset.updateMany({
      where: {
        id: input.assetId,
        workspaceId: input.workspaceId,
        ownerNamespace: input.ownerNamespace,
        status: 'active',
        currentVersionLinkId: input.expectedCurrentLinkId,
      },
      data: { status: 'deleted', updatedAt: now },
    })
    if (updated.count !== 1) return null
    const outbox = await insertOutbox(transaction, {
      id: input.outboxId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      platformVersionId: input.platformVersionId,
      holderId: input.holderId,
    })
    return { outbox }
  })
}

export function assetStoreOperations(assetsClient: ConnectedBusinessClient) {
  return {
    assetById: (assetId: string, workspaceId: string, ownerNamespace: string) =>
      selectAsset(assetsClient, assetId, workspaceId, ownerNamespace),

    async versionLinksForAsset(
      assetId: string,
      workspaceId: string,
      ownerNamespace: string,
    ): Promise<VersionLinkRecord[]> {
      const rows = await assetsClient.assetVersionLink.findMany({
        where: { assetId, workspaceId, ownerNamespace },
        orderBy: [{ versionNumber: 'asc' }, { createdAt: 'asc' }],
      })
      return rows.map(toVersionLinkRecord)
    },

    async versionLinkByPlatformId(
      platformVersionId: string,
      workspaceId: string,
      ownerNamespace: string,
    ): Promise<VersionLinkRecord | null> {
      const row = await assetsClient.assetVersionLink.findFirst({
        where: { platformVersionId, workspaceId, ownerNamespace },
      })
      return row ? toVersionLinkRecord(row) : null
    },

    async versionLinksBySha256(
      sha256: string,
      workspaceId: string,
      ownerNamespace: string,
    ): Promise<VersionLinkRecord[]> {
      const rows = await assetsClient.assetVersionLink.findMany({
        where: { sha256, workspaceId, ownerNamespace },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toVersionLinkRecord)
    },

    assetsForProject: (projectId: string, workspaceId: string, ownerNamespace: string) =>
      assetsForProject(assetsClient, projectId, workspaceId, ownerNamespace),

    updateAssetMetadata: (
      assetId: string,
      workspaceId: string,
      ownerNamespace: string,
      patch: { name?: string; category?: string; purpose?: string },
    ) => updateAssetMetadata(assetsClient, assetId, workspaceId, ownerNamespace, patch),

    markAssetDeleted: (
      input: StoreInput & {
        assetId: string
        expectedCurrentLinkId: string | null
        outboxId: string
        platformVersionId: string
        holderId: string
      },
    ) => markAssetDeleted(assetsClient, input),
  }
}
