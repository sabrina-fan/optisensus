import { randomUUID } from 'node:crypto'
import { accessFail, canWriteRole, type AccessResult } from './access-policy.js'
import type { AssetKernel, AssetContext } from './asset-kernel.js'
import { parseAssetPatchBody } from './asset-policy.js'
import { assetLibraryHolderId } from './asset-records.js'
import { assetView, referenceView, versionView, type AssetRoute } from './asset-views.js'

export async function listAssets(kernel: AssetKernel, route: AssetRoute): Promise<AccessResult> {
  const action = 'list_assets'
  const context = await kernel.requireProject(route, action)
  const assets = await context.assetStore.assetsForProject(
    context.project.id,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  const canWrite = canWriteRole(context.membership.role)
  const views = []
  for (const asset of assets) {
    const links = await kernel.assetLinks(context, asset.id)
    views.push(assetView(asset, links, canWrite))
  }
  return { status: 200, body: { status: 'ok', assets: views } }
}

export async function getAsset(
  kernel: AssetKernel,
  route: AssetRoute,
  assetId: string,
): Promise<AccessResult> {
  const action = 'read_asset'
  const context = await kernel.requireProject(route, action)
  const asset = await kernel.loadAsset(context, assetId, action, true)
  const reference = await kernel.requireAssetAccess(context, asset, action, false)
  const links = await kernel.assetLinks(context, asset.id)
  return {
    status: 200,
    body: {
      status: 'ok',
      asset: {
        ...assetView(asset, links, canWriteRole(context.membership.role)),
        versions: links.map(versionView),
        reference: reference === null ? null : referenceView(reference),
      },
    },
  }
}

export async function updateAsset(
  kernel: AssetKernel,
  route: AssetRoute,
  assetId: string,
  body: unknown,
): Promise<AccessResult> {
  const action = 'update_asset'
  const context = await kernel.requireProject(route, action)
  kernel.requireWrite(context, action)
  const patch = kernel.parseBody(parseAssetPatchBody(body), context, action)
  const asset = await kernel.loadAsset(context, assetId, action)
  await kernel.requireAssetAccess(context, asset, action, false)
  const updated = await context.assetStore.updateAssetMetadata(
    asset.id,
    context.workspace.id,
    context.entitlement.ownerNamespace,
    patch,
  )
  if (!updated) kernel.denyAsset(context, action, 'asset_not_found', { assetId })
  const links = await kernel.assetLinks(context, asset.id)
  kernel.guard.log('assets.audit', {
    outcome: 'ok',
    action,
    ...kernel.logFields(context, context.project.id),
    assetId: asset.id,
  })
  return {
    status: 200,
    body: { status: 'ok', asset: assetView(updated, links, canWriteRole(context.membership.role)) },
  }
}

async function deleteResult(
  kernel: AssetKernel,
  context: AssetContext,
  assetId: string,
): Promise<AccessResult | null> {
  const reloaded = await context.assetStore.assetById(
    assetId,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  if (reloaded?.status === 'deleted') return { status: 200, body: { status: 'ok' } }
  return null
}

export async function deleteAsset(
  kernel: AssetKernel,
  route: AssetRoute,
  assetId: string,
): Promise<AccessResult> {
  const action = 'delete_asset'
  const context = await kernel.requireProject(route, action)
  kernel.requireWrite(context, action)
  const asset = await kernel.loadAsset(context, assetId, action, true)
  if (asset.projectId !== context.project.id) {
    kernel.denyAsset(context, action, 'asset_owned_by_other_project', { assetId })
  }
  if (asset.status === 'deleted') return { status: 200, body: { status: 'ok' } }
  const links = await kernel.assetLinks(context, asset.id)
  const currentLink = links.find((link) => link.id === asset.currentVersionLinkId) ?? links.at(-1) ?? null
  if (!currentLink) {
    accessFail(
      'ASSET_STATE_INCONSISTENT',
      '素材版本状态异常，请刷新后重试',
      409,
      'asset_missing_current_version',
    )
  }
  const result = await context.assetStore.markAssetDeleted({
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    assetId: asset.id,
    expectedCurrentLinkId: asset.currentVersionLinkId,
    outboxId: `obx_${randomUUID()}`,
    platformVersionId: currentLink.platformVersionId,
    holderId: assetLibraryHolderId(asset.id),
  })
  if (result === null) {
    const deleted = await deleteResult(kernel, context, asset.id)
    if (deleted) return deleted
    accessFail('ASSET_VERSION_CONFLICT', '素材状态已变化，请刷新后重试', 409, 'asset_delete_conflict')
  }
  await kernel.drainOutbox(context)
  kernel.guard.log('assets.audit', {
    outcome: 'ok',
    action,
    ...kernel.logFields(context, context.project.id),
    assetId: asset.id,
  })
  return { status: 200, body: { status: 'ok' } }
}

export async function outboxReconcile(kernel: AssetKernel, route: AssetRoute): Promise<AccessResult> {
  const action = 'reconcile_asset_outbox'
  const context = await kernel.requireProject(route, action)
  kernel.requireWrite(context, action)
  const outbox = await kernel.drainOutbox(context)
  kernel.guard.log('assets.audit', {
    outcome: 'ok',
    action,
    ...kernel.logFields(context, context.project.id),
    ...outbox,
  })
  return { status: 200, body: { status: 'ok', outbox } }
}
