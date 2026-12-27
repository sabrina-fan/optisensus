import { randomUUID } from 'node:crypto'
import type { AssetStore } from '../asset-store.js'
import type { ImportedSource } from '../hypit/source.ts'
import type { PopostPlatformService } from '../popost/platform.service.ts'
import type { RemakePlanHttpScope } from '../remake-plan/types.ts'

export async function registerImportedSource(
  store: AssetStore,
  scope: RemakePlanHttpScope,
  storage: PopostPlatformService,
  source: ImportedSource,
) {
  const links = await store.versionLinksBySha256(source.sha256, scope.workspaceId, scope.ownerNamespace)
  for (const link of links) {
    const asset = await store.assetById(link.assetId, scope.workspaceId, scope.ownerNamespace)
    if (
      asset?.projectId === scope.projectId &&
      asset.status === 'active' &&
      link.contentType === source.mimeType
    ) {
      return { assetId: link.assetId, versionId: link.platformVersionId }
    }
  }
  const caller = storage.callerOf(scope)
  const { version } = await storage.uploadOutput(caller, source.data, source.fileName, source.mimeType, {
    retentionClass: 'original',
  })
  const { asset } = await store.registerGeneratedArtifact({
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    projectId: scope.projectId,
    assetId: randomUUID(),
    linkId: randomUUID(),
    assetName: source.fileName,
    category: 'video',
    purpose: 'reference',
    platformVersionId: version.versionId,
    digest: version.sha256,
    byteSize: version.byteSize,
    mediaType: version.contentType,
    fileName: source.fileName,
  })
  return { assetId: asset.id, versionId: version.versionId }
}
