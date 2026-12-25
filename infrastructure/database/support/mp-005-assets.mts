import type { ConnectedBusinessClient } from '../src/prisma.mts'

export type LAssetSeed = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly assetId: string
  readonly versionId: string
  readonly status?: string
  readonly digest?: string
  readonly contentType?: string
  readonly reference?: {
    readonly projectId: string
    readonly state: string
    readonly platformVersionId?: string
  } | null
}

export async function seedLAsset(client: ConnectedBusinessClient, input: LAssetSeed): Promise<void> {
  const now = new Date()
  const linkId = `link_${input.assetId}`
  await client.asset.create({
    data: {
      id: input.assetId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      projectId: input.projectId,
      name: '合成授权样片',
      category: 'image',
      purpose: 'reference',
      status: input.status ?? 'active',
      currentVersionLinkId: linkId,
      createdAt: now,
      updatedAt: now,
    },
  })
  await client.assetVersionLink.create({
    data: {
      id: linkId,
      assetId: input.assetId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      platformVersionId: input.versionId,
      platformUploadId: null,
      sha256: input.digest ?? 'a'.repeat(64),
      byteSize: BigInt(1024),
      contentType: input.contentType ?? 'image/jpeg',
      fileName: '合成样片.jpg',
      versionNumber: 1,
      createdAt: now,
    },
  })
  if (input.reference) {
    await client.assetReference.create({
      data: {
        id: `ref_${input.assetId}`,
        assetId: input.assetId,
        versionLinkId: linkId,
        platformVersionId: input.reference.platformVersionId ?? input.versionId,
        projectId: input.reference.projectId,
        workspaceId: input.workspaceId,
        ownerNamespace: input.ownerNamespace,
        holderId: `holder_${input.assetId}`,
        state: input.reference.state,
        createdAt: now,
        updatedAt: now,
      },
    })
  }
}

export type LAssetMetadataUpdate = {
  readonly assetId: string
  readonly name: string
  readonly category: string
  readonly fileName: string
  readonly contentType: string
}

export async function updateLAssetMetadata(
  client: ConnectedBusinessClient,
  input: LAssetMetadataUpdate,
): Promise<void> {
  await client.asset.update({
    where: { id: input.assetId },
    data: { name: input.name, category: input.category },
  })
  await client.assetVersionLink.update({
    where: { id: `link_${input.assetId}` },
    data: { fileName: input.fileName, contentType: input.contentType },
  })
}

export async function readGeneratedAsset(client: ConnectedBusinessClient, assetId: string) {
  return client.asset.findUnique({ where: { id: assetId } })
}

export async function readGeneratedVersionLink(client: ConnectedBusinessClient, platformVersionId: string) {
  return client.assetVersionLink.findUnique({ where: { platformVersionId } })
}

export async function countProjectAssets(
  client: ConnectedBusinessClient,
  projectId: string,
): Promise<number> {
  return client.asset.count({ where: { projectId } })
}
