import { saveGenerationReceipt, type GenerationReceipt } from './asset-store-generation-receipt.ts'
import type { ConnectedBusinessClient } from '@optisensus/database'
import {
  toAssetRecord,
  toVersionLinkRecord,
  type AssetRecord,
  type VersionLinkRecord,
} from './asset-records.js'
import type { RegisterGeneratedArtifactInput } from './asset-store-types.js'

export type RegisteredGeneratedArtifact = {
  readonly asset: AssetRecord
  readonly link: VersionLinkRecord
  readonly created: boolean
}

type GeneratedWriter = Pick<ConnectedBusinessClient, 'asset' | 'assetVersionLink'>

async function scopedArtifact(
  writer: GeneratedWriter,
  input: RegisterGeneratedArtifactInput,
  linkRow: NonNullable<Awaited<ReturnType<GeneratedWriter['assetVersionLink']['findUnique']>>>,
): Promise<RegisteredGeneratedArtifact> {
  const assetRow = await writer.asset.findFirst({
    where: {
      id: linkRow.assetId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
    },
  })
  if (assetRow === null || assetRow.projectId !== input.projectId) {
    throw new Error('generated artifact belongs to another project')
  }
  return {
    asset: toAssetRecord(assetRow),
    link: toVersionLinkRecord(linkRow),
    created: false,
  }
}

async function existingArtifact(
  writer: GeneratedWriter,
  input: RegisterGeneratedArtifactInput,
  strictScope: boolean,
): Promise<RegisteredGeneratedArtifact | null> {
  const linkRow = await writer.assetVersionLink.findUnique({
    where: { platformVersionId: input.platformVersionId },
  })
  if (linkRow === null) return null
  if (
    strictScope &&
    (linkRow.workspaceId !== input.workspaceId || linkRow.ownerNamespace !== input.ownerNamespace)
  ) {
    throw new Error('generated artifact belongs to another scope')
  }
  return scopedArtifact(writer, input, linkRow)
}

async function createGeneratedArtifact(
  writer: GeneratedWriter,
  input: RegisterGeneratedArtifactInput,
): Promise<RegisteredGeneratedArtifact> {
  const now = new Date()
  const assetRow = await writer.asset.create({
    data: {
      id: input.assetId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      projectId: input.projectId,
      name: input.assetName,
      category: input.category,
      purpose: input.purpose,
      status: 'active',
      currentVersionLinkId: input.linkId,
      createdAt: now,
      updatedAt: now,
    },
  })
  const linkRow = await writer.assetVersionLink.create({
    data: {
      id: input.linkId,
      assetId: input.assetId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      platformVersionId: input.platformVersionId,
      platformUploadId: null,
      sha256: input.digest,
      byteSize: BigInt(input.byteSize),
      contentType: input.mediaType,
      fileName: input.fileName,
      versionNumber: 1,
      createdAt: now,
    },
  })
  return {
    asset: toAssetRecord(assetRow),
    link: toVersionLinkRecord(linkRow),
    created: true,
  }
}

export async function registerArtifactInTransaction(
  writer: GeneratedWriter,
  input: RegisterGeneratedArtifactInput,
) {
  const found = await existingArtifact(writer, input, true)
  return found ?? createGeneratedArtifact(writer, input)
}

async function registerGeneratedArtifact(
  assetsClient: ConnectedBusinessClient,
  input: RegisterGeneratedArtifactInput,
): Promise<RegisteredGeneratedArtifact> {
  const existing = await existingArtifact(assetsClient, input, true)
  if (existing !== null) return existing
  try {
    return await assetsClient.$transaction((transaction) => registerArtifactInTransaction(transaction, input))
  } catch (error) {
    const raced = await existingArtifact(assetsClient, input, false).catch(() => null)
    if (raced !== null) return raced
    throw error
  }
}

export function generatedStoreOperations(assetsClient: ConnectedBusinessClient) {
  return {
    saveGenerationReceipt: (receipt: GenerationReceipt) => saveGenerationReceipt(assetsClient, receipt),
    registerGeneratedArtifact: (input: RegisterGeneratedArtifactInput) =>
      registerGeneratedArtifact(assetsClient, input),
  }
}
