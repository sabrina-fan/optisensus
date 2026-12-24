import type { AssetContext } from './asset-kernel.js'
import type { VersionLinkRecord } from './asset-records.js'
import { normalizedContentType } from './asset-views.js'
import type { RemakeReferenceRecord } from './remake-store.js'
import type { RemakeRuntime } from './remake-runtime.js'

type PlatformVersion = Awaited<ReturnType<AssetContext['platform']['getVersion']>>

function lockedSourceFields(reference: RemakeReferenceRecord): Record<string, unknown> {
  return {
    referenceId: reference.id,
    assetId: reference.assetId,
    sourceVersionId: reference.sourceVersionId,
  }
}

function ensureLinkMatches(
  runtime: RemakeRuntime,
  action: string,
  context: AssetContext,
  reference: RemakeReferenceRecord,
  link: VersionLinkRecord | null,
): void {
  const fields = lockedSourceFields(reference)
  if (!link || link.assetId !== reference.assetId) {
    runtime.fail(action, context, fields, {
      code: 'REMAKE_SOURCE_UNAVAILABLE',
      message: '参考片源版本不可用',
      status: 409,
      reason: 'source_version_unavailable',
    })
  }
  if (
    link.sha256 !== reference.sha256 ||
    link.byteSize !== reference.byteSize ||
    normalizedContentType(link.contentType) !== reference.contentType
  ) {
    runtime.fail(action, context, fields, {
      code: 'REMAKE_SOURCE_MISMATCH',
      message: '参考片源版本与锁定信息不一致',
      status: 409,
      reason: 'source_version_mismatch',
    })
  }
}

function ensurePlatformVersionReady(
  runtime: RemakeRuntime,
  action: string,
  context: AssetContext,
  reference: RemakeReferenceRecord,
  platformVersion: PlatformVersion,
): void {
  const fields = lockedSourceFields(reference)
  if (platformVersion.status !== 'ready') {
    runtime.fail(action, context, fields, {
      code: 'REMAKE_SOURCE_UNAVAILABLE',
      message: '参考片源版本不可用',
      status: 409,
      reason: 'source_version_not_ready',
    })
  }
  if (
    platformVersion.sha256 !== reference.sha256 ||
    platformVersion.byteSize !== reference.byteSize ||
    normalizedContentType(platformVersion.contentType) !== reference.contentType
  ) {
    runtime.fail(action, context, fields, {
      code: 'REMAKE_SOURCE_MISMATCH',
      message: '参考片源版本与锁定信息不一致',
      status: 409,
      reason: 'source_version_mismatch',
    })
  }
}

export async function verifyLockedSource(
  runtime: RemakeRuntime,
  action: string,
  context: AssetContext,
  reference: RemakeReferenceRecord,
): Promise<void> {
  const asset = await runtime.kernel.loadAsset(context, reference.assetId, action)
  await runtime.kernel.requireAssetAccess(context, asset, action, true)
  const link = await context.assetStore.versionLinkByPlatformId(
    reference.sourceVersionId,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  ensureLinkMatches(runtime, action, context, reference, link)
  const platformVersion = await context.platform.getVersion(
    runtime.kernel.caller(context),
    reference.sourceVersionId,
  )
  ensurePlatformVersionReady(runtime, action, context, reference, platformVersion)
}
