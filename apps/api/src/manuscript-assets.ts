import type { AssetRecord, VersionLinkRecord } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import { ManuscriptError } from './manuscript/errors.js'
import { insertionAssetKey } from './manuscript/plan.js'
import type { InsertionInput, ManuscriptAssetRef } from './manuscript/types.js'
import type { ManuscriptHttpScope } from './manuscript-http-support.js'

type AssetTarget = { assetId: string; versionId: string }

function targetKey(target: AssetTarget): string {
  return `${target.assetId}\u0000${target.versionId}`
}

async function accessibleAsset(
  assets: AssetStore,
  scope: ManuscriptHttpScope,
  assetId: string,
): Promise<AssetRecord> {
  const asset = await assets.assetById(assetId, scope.workspaceId, scope.ownerNamespace)
  if (!asset || asset.status !== 'active') {
    throw new ManuscriptError('MANUSCRIPT_ASSET_UNAVAILABLE', '素材不存在或无权访问')
  }
  if (asset.projectId === scope.projectId) return asset
  const reference = await assets.referenceFor(
    scope.projectId,
    asset.id,
    scope.workspaceId,
    scope.ownerNamespace,
  )
  if (!reference || reference.state !== 'active') {
    throw new ManuscriptError('MANUSCRIPT_ASSET_UNAVAILABLE', '素材不存在或无权访问')
  }
  return asset
}

async function assetVersionLink(
  assets: AssetStore,
  scope: ManuscriptHttpScope,
  asset: AssetRecord,
  versionId: string,
): Promise<VersionLinkRecord> {
  const link = await assets.versionLinkByPlatformId(versionId, scope.workspaceId, scope.ownerNamespace)
  if (!link || link.assetId !== asset.id) {
    throw new ManuscriptError('MANUSCRIPT_ASSET_VERSION_UNAVAILABLE', '素材版本不存在或无权访问')
  }
  return link
}

function isImageAsset(category: string, contentType: string): boolean {
  const normalized = contentType.toLowerCase()
  if (normalized.startsWith('image/')) return true
  if (normalized.startsWith('video/')) return false
  return category === 'image'
}

async function resolveAssetRef(
  assets: AssetStore,
  scope: ManuscriptHttpScope,
  target: AssetTarget,
): Promise<ManuscriptAssetRef> {
  const asset = await accessibleAsset(assets, scope, target.assetId)
  const link = await assetVersionLink(assets, scope, asset, target.versionId)
  if (!isImageAsset(asset.category, link.contentType)) {
    throw new ManuscriptError('MANUSCRIPT_ASSET_UNSUPPORTED', '插图素材仅支持图片')
  }
  return {
    assetId: asset.id,
    versionId: link.platformVersionId,
    name: asset.name,
    kind: 'image',
    contentType: link.contentType,
    fileName: link.fileName,
    sha256: link.sha256,
    byteSize: link.byteSize,
  }
}

export async function resolveInsertionAssets(
  assets: AssetStore,
  scope: ManuscriptHttpScope,
  insertions: readonly InsertionInput[],
): Promise<Map<string, ManuscriptAssetRef>> {
  const pending = new Map<string, Promise<ManuscriptAssetRef>>()
  for (const insertion of insertions) {
    const key = targetKey(insertion)
    if (!pending.has(key)) pending.set(key, resolveAssetRef(assets, scope, insertion))
  }
  const result = new Map<string, ManuscriptAssetRef>()
  for (const insertion of insertions) {
    const ref = await pending.get(targetKey(insertion))
    if (!ref) continue
    result.set(insertionAssetKey(ref.assetId, ref.versionId), ref)
  }
  return result
}
