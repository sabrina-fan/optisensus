import { accessFail } from '../access-policy.js'
import type { AssetStore } from '../asset-store.js'
import { resolveAuthorizedSample } from '../mp-005-sample.js'
import { isRecord, MP005_PATTERNS } from '../mp-005-contract-base.js'
import type { RemakePlanHttpScope } from '../remake-plan/types.ts'
import type { PopostPlatformService } from '../popost/platform.service.ts'
import { downloadLink } from './link.ts'
import { registerImportedSource } from './link-import.ts'

export function invalid(): never {
  accessFail('INVALID_INPUT', 'Hypit 请求参数不合法', 400, 'invalid_input')
}

export function identifier(value: unknown) {
  if (typeof value !== 'string' || !MP005_PATTERNS.profileKey.test(value)) invalid()
  return value
}

export async function video(store: AssetStore, scope: RemakePlanHttpScope, value: unknown) {
  if (!isRecord(value)) invalid()
  const assetId = identifier(value.assetId)
  const versionId = identifier(value.versionId)
  const sample = await resolveAuthorizedSample(store, scope, assetId, versionId)
  const asset = await store.assetById(assetId, scope.workspaceId, scope.ownerNamespace)
  const link = await store.versionLinkByPlatformId(versionId, scope.workspaceId, scope.ownerNamespace)
  if (!link || link.assetId !== assetId || !sample.mediaType.startsWith('video/')) invalid()
  if (link.byteSize > 100 * 1024 * 1024)
    accessFail('SOURCE_TOO_LARGE', '原片不能超过 100 MB', 413, 'source_too_large')
  return {
    assetId,
    versionId,
    name: asset?.name || '原片',
    sha256: sample.digest,
    byteSize: link.byteSize,
    mimeType: sample.mediaType,
  }
}
export type Video = Awaited<ReturnType<typeof video>>

export async function importLink(
  store: AssetStore,
  scope: RemakePlanHttpScope,
  storage: PopostPlatformService,
  url: unknown,
) {
  if (typeof url !== 'string' || url.length > 4096) invalid()
  const origins = (process.env.HYPIT_ALLOWED_ORIGINS ?? '').split(',').map((entry) => entry.trim())
  const source = await downloadLink(url, origins)
  return registerImportedSource(store, scope, storage, source)
}
