import { accessFail, isIdentifier, type AccessResult } from './access-policy.js'
import type { AssetContext, AssetKernel } from './asset-kernel.js'
import { parseReadGrantBody } from './asset-policy.js'
import type { AssetRecord, VersionLinkRecord } from './asset-records.js'
import type { AssetRoute } from './asset-views.js'

const grantAction = 'issue_asset_read_grant'

export async function assetVersionTarget(
  kernel: AssetKernel,
  context: AssetContext,
  assetId: string,
  versionId: string,
  action: string,
): Promise<{ asset: AssetRecord; link: VersionLinkRecord }> {
  const asset = await kernel.loadAsset(context, assetId, action, true)
  const reference = await context.assetStore.referenceFor(
    context.project.id,
    asset.id,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  const allowed =
    asset.projectId === context.project.id || (reference !== null && reference.state === 'active')
  if (!allowed) kernel.denyAsset(context, action, 'asset_not_accessible', { assetId: asset.id })
  if (!isIdentifier(versionId)) {
    return kernel.denyAsset(context, action, 'version_id_invalid', {
      code: 'ASSET_VERSION_FORBIDDEN',
      message: '素材版本不存在或无权访问',
      assetId: asset.id,
    })
  }
  const link = await context.assetStore.versionLinkByPlatformId(
    versionId,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  if (!link || link.assetId !== asset.id) {
    return kernel.denyAsset(context, action, 'version_not_found', {
      code: 'ASSET_VERSION_FORBIDDEN',
      message: '素材版本不存在或无权访问',
      assetId: asset.id,
    })
  }
  return { asset, link }
}

async function grantTarget(
  kernel: AssetKernel,
  context: AssetContext,
  assetId: string,
  versionId: string,
): Promise<{ asset: AssetRecord; link: VersionLinkRecord }> {
  return assetVersionTarget(kernel, context, assetId, versionId, grantAction)
}

export async function issueReadGrant(
  kernel: AssetKernel,
  route: AssetRoute,
  assetId: string,
  versionId: string,
  body: unknown,
): Promise<AccessResult> {
  const context = await kernel.requireProject(route, grantAction)
  const input = kernel.parseBody(parseReadGrantBody(body), context, grantAction)
  const { asset, link } = await grantTarget(kernel, context, assetId, versionId)
  const grant = await context.platform.issueReadGrant(
    kernel.caller(context),
    link.platformVersionId,
    input.purpose,
  )
  if (!grant.url || !grant.method || !grant.expiresAt) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_invalid')
  }
  kernel.guard.log('assets.audit', {
    outcome: 'ok',
    action: grantAction,
    ...kernel.logFields(context, context.project.id),
    assetId: asset.id,
    versionId: link.platformVersionId,
    purpose: input.purpose,
  })
  return {
    status: 201,
    body: {
      status: 'ok',
      grant: {
        url: grant.url,
        method: grant.method,
        expiresAt: grant.expiresAt,
        purpose: grant.purpose,
        versionId: grant.versionId,
      },
    },
  }
}
