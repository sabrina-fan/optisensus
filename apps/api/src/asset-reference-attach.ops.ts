import { authorizeCanvasSource, releaseUncommitted } from './asset-canvas-source.js'
import type { CanvasDatabaseService } from './canvas-database.service.js'
import { randomUUID } from 'node:crypto'
import { AccessError, accessFail, isIdentifier, type AccessResult } from './access-policy.js'
import type { AssetContext, AssetKernel } from './asset-kernel.js'
import { parseAttachReferenceBody } from './asset-policy.js'
import {
  referenceHolderId,
  type AssetRecord,
  type ReferenceRecord,
  type VersionLinkRecord,
} from './asset-records.js'
import { referenceView, type AssetRoute } from './asset-views.js'

async function attachLink(
  kernel: AssetKernel,
  context: AssetContext,
  asset: AssetRecord,
  versionId: string | undefined,
): Promise<VersionLinkRecord> {
  const links = await kernel.assetLinks(context, asset.id)
  if (versionId === undefined) {
    const link = links.find((entry) => entry.id === asset.currentVersionLinkId) ?? links.at(-1) ?? null
    if (!link)
      accessFail('ASSET_VERSION_UNAVAILABLE', '素材版本不可用，请重新选择或上传', 409, 'version_missing')
    return link
  }
  const matched = await context.assetStore.versionLinkByPlatformId(
    versionId,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  if (!matched || matched.assetId !== asset.id) {
    kernel.denyAsset(context, 'attach_asset_reference', 'version_not_found', {
      code: 'ASSET_VERSION_FORBIDDEN',
      message: '素材版本不存在或无权访问',
      assetId: asset.id,
    })
  }
  return matched
}

async function pendingHoldReference(
  kernel: AssetKernel,
  context: AssetContext,
  params: { asset: AssetRecord; link: VersionLinkRecord; referenceId: string; holderId: string },
): Promise<AccessResult> {
  const { asset, link, referenceId, holderId } = params
  try {
    const pending = await context.assetStore.createReference({
      id: referenceId,
      assetId: asset.id,
      versionLinkId: link.id,
      platformVersionId: link.platformVersionId,
      projectId: context.project.id,
      workspaceId: context.workspace.id,
      ownerNamespace: context.entitlement.ownerNamespace,
      holderId,
      state: 'pending_hold',
    })
    kernel.guard.log('assets.audit', {
      outcome: 'pending_hold',
      action: 'attach_asset_reference',
      ...kernel.logFields(context, context.project.id),
      assetId: asset.id,
      referenceId: pending.id,
    })
    return { status: 202, body: { status: 'ok', reference: referenceView(pending) } }
  } catch (storeError) {
    if (storeError instanceof AccessError) throw storeError
    const raced = await context.assetStore.referenceFor(
      context.project.id,
      asset.id,
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )
    if (raced) return { status: 202, body: { status: 'ok', reference: referenceView(raced) } }
    throw storeError
  }
}

async function createActiveReference(
  kernel: AssetKernel,
  context: AssetContext,
  params: { asset: AssetRecord; link: VersionLinkRecord; referenceId: string; holderId: string },
): Promise<AccessResult> {
  const { asset, link, referenceId, holderId } = params
  const created = await context.assetStore.createReference({
    id: referenceId,
    assetId: asset.id,
    versionLinkId: link.id,
    platformVersionId: link.platformVersionId,
    projectId: context.project.id,
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    holderId,
    state: 'active',
  })
  kernel.guard.log('assets.audit', {
    outcome: 'ok',
    action: 'attach_asset_reference',
    ...kernel.logFields(context, context.project.id),
    assetId: asset.id,
    referenceId: created.id,
  })
  return { status: 201, body: { status: 'ok', reference: referenceView(created) } }
}

function replayReference(existing: ReferenceRecord, required?: VersionLinkRecord): AccessResult {
  const same =
    !required ||
    (existing.versionLinkId === required.id && existing.platformVersionId === required.platformVersionId)
  if (existing.state !== 'active' || !same)
    accessFail('ASSET_REFERENCE_EXISTS', '素材引用状态需重试或重新选择', 409, 'reference_not_attachable')
  return { status: 200, body: { status: 'ok', reference: referenceView(existing) } }
}

export async function attachReference(
  kernel: AssetKernel,
  canvases: CanvasDatabaseService,
  route: AssetRoute,
  assetId: string,
  body: unknown,
): Promise<AccessResult> {
  const action = 'attach_asset_reference'
  const context = await kernel.requireProject(route, action)
  kernel.requireWrite(context, action)
  const input = kernel.parseBody(parseAttachReferenceBody(body), context, action)
  const asset = await kernel.loadAsset(context, assetId, action)
  const link = await attachLink(kernel, context, asset, input.versionId)
  const recheck = await authorizeCanvasSource(kernel, canvases, route, context, {
    link,
    source: input.sourceCanvas,
    action,
  })
  const existing = await context.assetStore.referenceFor(
    context.project.id,
    asset.id,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  if (existing) return replayReference(existing, recheck ? link : undefined)
  const referenceId = `ref_${randomUUID()}`
  const holderId = referenceHolderId(referenceId)
  try {
    await context.platform.acquireHold(kernel.caller(context), link.platformVersionId, holderId)
  } catch (error) {
    if (!recheck && error instanceof AccessError && error.code === 'PLATFORM_UNAVAILABLE') {
      return pendingHoldReference(kernel, context, { asset, link, referenceId, holderId })
    }
    throw error
  }
  try {
    await recheck?.()
    return await createActiveReference(kernel, context, { asset, link, referenceId, holderId })
  } catch (error) {
    if (recheck) await releaseUncommitted(kernel, context, link.platformVersionId, holderId)
    else
      await context.platform
        .releaseHold(kernel.caller(context), link.platformVersionId, holderId)
        .catch(() => undefined)
    throw error
  }
}

export async function deleteReference(
  kernel: AssetKernel,
  route: AssetRoute,
  assetId: string,
  referenceId: string,
): Promise<AccessResult> {
  const action = 'delete_asset_reference'
  const context = await kernel.requireProject(route, action)
  kernel.requireWrite(context, action)
  if (!isIdentifier(assetId) || !isIdentifier(referenceId)) {
    kernel.denyAsset(context, action, 'reference_id_invalid', { assetId })
  }
  const existing = await context.assetStore.referenceById(
    referenceId,
    context.project.id,
    assetId,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  if (!existing) {
    kernel.denyAsset(context, action, 'reference_not_found', {
      code: 'ASSET_REFERENCE_FORBIDDEN',
      message: '素材引用不存在或无权访问',
      assetId,
    })
  }
  const result = await context.assetStore.releaseReference({
    referenceId,
    assetId,
    projectId: context.project.id,
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    outboxId: `obx_${randomUUID()}`,
  })
  if (!result) {
    kernel.denyAsset(context, action, 'reference_not_found', {
      code: 'ASSET_REFERENCE_FORBIDDEN',
      message: '素材引用不存在或无权访问',
      assetId,
    })
  }
  if (result.outbox !== null) await kernel.drainOutbox(context)
  kernel.guard.log('assets.audit', {
    outcome: 'ok',
    action,
    ...kernel.logFields(context, context.project.id),
    assetId,
    referenceId,
  })
  return { status: 200, body: { status: 'ok', reference: referenceView(result.reference) } }
}

async function referenceForReconcile(
  kernel: AssetKernel,
  context: AssetContext,
  assetId: string,
  referenceId: string,
): Promise<ReferenceRecord> {
  const action = 'reconcile_asset_reference'
  if (!isIdentifier(assetId) || !isIdentifier(referenceId)) {
    kernel.denyAsset(context, action, 'reference_id_invalid', { assetId })
  }
  const asset = await kernel.loadAsset(context, assetId, action, true)
  await kernel.requireAssetAccess(context, asset, action, false)
  const ref = await context.assetStore.referenceById(
    referenceId,
    context.project.id,
    assetId,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  if (!ref) {
    kernel.denyAsset(context, action, 'reference_not_found', {
      code: 'ASSET_REFERENCE_FORBIDDEN',
      message: '素材引用不存在或无权访问',
      assetId,
    })
  }
  return ref
}

async function reactivateReference(
  kernel: AssetKernel,
  context: AssetContext,
  ref: ReferenceRecord,
  recheck?: () => Promise<void>,
): Promise<AccessResult> {
  const key = {
    referenceId: ref.id,
    projectId: context.project.id,
    assetId: ref.assetId,
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
  }
  try {
    await context.platform.acquireHold(kernel.caller(context), ref.platformVersionId, ref.holderId)
  } catch (error) {
    if (error instanceof AccessError && error.code === 'ASSET_VERSION_UNAVAILABLE') {
      await context.assetStore.setReferenceState(key, 'needs_reselect')
      accessFail(
        'REFERENCE_NEEDS_RESELECT',
        '素材版本已不可用，请重新选择或上传',
        409,
        'reference_needs_reselect',
      )
    }
    throw error
  }
  try {
    await recheck?.()
  } catch (error) {
    await releaseUncommitted(kernel, context, ref.platformVersionId, ref.holderId)
    throw error
  }
  const activated = await context.assetStore.setReferenceState(key, 'active')
  if (!activated) {
    accessFail('ASSET_STATE_INCONSISTENT', '素材引用状态异常，请重试', 409, 'reference_state_inconsistent')
  }
  kernel.guard.log('assets.audit', {
    outcome: 'ok',
    action: 'reconcile_asset_reference',
    ...kernel.logFields(context, context.project.id),
    assetId: ref.assetId,
    referenceId: ref.id,
  })
  return { status: 200, body: { status: 'ok', reference: referenceView(activated) } }
}

export async function reconcileReference(
  kernel: AssetKernel,
  canvases: CanvasDatabaseService,
  route: AssetRoute,
  assetId: string,
  referenceId: string,
): Promise<AccessResult> {
  const action = 'reconcile_asset_reference'
  const context = await kernel.requireProject(route, action)
  kernel.requireWrite(context, action)
  const ref = await referenceForReconcile(kernel, context, assetId, referenceId)
  if (ref.state === 'active') return { status: 200, body: { status: 'ok', reference: referenceView(ref) } }
  if (ref.state === 'released')
    accessFail('ASSET_REFERENCE_RELEASED', '素材引用已释放', 409, 'reference_released')
  if (context.entitlement.workbench !== 'ic') return reactivateReference(kernel, context, ref)
  const link = await context.assetStore.versionLinkByPlatformId(
    ref.platformVersionId,
    ref.workspaceId,
    ref.ownerNamespace,
  )
  if (!link || link.id !== ref.versionLinkId)
    kernel.denyAsset(context, action, 'reference_version_missing', { assetId })
  const recheck = await authorizeCanvasSource(kernel, canvases, route, context, { link, action })
  return reactivateReference(kernel, context, ref, recheck)
}
