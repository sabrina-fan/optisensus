import { accessFail } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import { normalizedContentType } from './asset-views.js'

export type AuthorizedSample = {
  readonly assetVersionId: string
  readonly digest: string
  readonly mediaType: string
}

export type SampleScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
}

function denySample(): never {
  accessFail('ASSET_FORBIDDEN', '素材不存在或无权访问', 403, 'asset_forbidden')
}

export async function resolveAuthorizedSample(
  store: AssetStore,
  scope: SampleScope,
  assetId: string,
  versionId: string,
): Promise<AuthorizedSample> {
  const asset = await store.assetById(assetId, scope.workspaceId, scope.ownerNamespace)
  if (!asset || asset.status !== 'active') denySample()
  const reference = await store.referenceFor(
    scope.projectId,
    asset.id,
    scope.workspaceId,
    scope.ownerNamespace,
  )
  const owned = asset.projectId === scope.projectId
  const referenced = reference !== null && reference.state === 'active'
  if (!owned && !referenced) denySample()
  const links = await store.versionLinksForAsset(asset.id, scope.workspaceId, scope.ownerNamespace)
  const link = links.find((item) => item.platformVersionId === versionId)
  if (!link) denySample()
  if (!owned && referenced && reference.platformVersionId !== link.platformVersionId) denySample()
  return {
    assetVersionId: link.platformVersionId,
    digest: link.sha256,
    mediaType: normalizedContentType(link.contentType),
  }
}
