import type { AssetRecord, VersionLinkRecord } from '../asset-records.js'
import type { AssetStore } from '../asset-store.js'

export type AssetAccessScope = {
  workspaceId: string
  ownerNamespace: string
  projectId: string
}

export type AssetTarget = {
  assetId: string
  versionId: string
}

export type AccessibleVersion = {
  asset: AssetRecord
  link: VersionLinkRecord
}

export async function accessibleVersion(
  assets: AssetStore,
  scope: AssetAccessScope,
  target: AssetTarget,
): Promise<AccessibleVersion | null> {
  const asset = await assets.assetById(target.assetId, scope.workspaceId, scope.ownerNamespace)
  if (!asset || asset.status !== 'active') return null
  if (asset.projectId !== scope.projectId) {
    const reference = await assets.referenceFor(
      scope.projectId,
      asset.id,
      scope.workspaceId,
      scope.ownerNamespace,
    )
    if (!reference || reference.state !== 'active') return null
  }
  const link = await assets.versionLinkByPlatformId(target.versionId, scope.workspaceId, scope.ownerNamespace)
  if (!link || link.assetId !== asset.id) return null
  return { asset, link }
}
