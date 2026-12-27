import { randomUUID } from 'node:crypto'
import { accessFail, canWriteRole, type AccessResult } from './access-policy.js'
import type { AssetKernel, AssetContext } from './asset-kernel.js'
import { parseUploadCompleteBody, parseUploadCreateBody, type UploadCompleteInput } from './asset-policy.js'
import { assetLibraryHolderId, referenceHolderId, type UploadIntentRecord } from './asset-records.js'
import type { VersionLinkRecord } from './asset-records.js'
import { AssetStoreConflict } from './asset-store.js'
import {
  assetView,
  normalizedContentType,
  referenceView,
  uploadView,
  versionView,
  type AssetRoute,
} from './asset-views.js'
import type { PlatformVersion } from './platform-assets.client.js'

const completeAction = 'complete_asset_upload'

function platformVersionMatches(
  version: PlatformVersion,
  input: UploadCompleteInput,
  intent: UploadIntentRecord,
): boolean {
  return (
    version.status === 'ready' &&
    version.sha256 === input.sha256 &&
    version.byteSize === intent.byteSize &&
    normalizedContentType(version.contentType) === normalizedContentType(intent.contentType)
  )
}

async function releaseHolds(
  kernel: AssetKernel,
  context: AssetContext,
  versionId: string,
  holderIds: readonly string[],
): Promise<void> {
  for (const holderId of [...holderIds].reverse()) {
    await context.platform.releaseHold(kernel.caller(context), versionId, holderId).catch(() => undefined)
  }
}

function newAssetCompleteInput(
  context: AssetContext,
  params: { intent: UploadIntentRecord; input: UploadCompleteInput; platformVersion: PlatformVersion },
  ids: { assetId: string; linkId: string; referenceId: string; referenceHolder: string },
) {
  const { intent, input, platformVersion } = params
  return {
    uploadId: intent.id,
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    projectId: context.project.id,
    assetId: ids.assetId,
    name: input.name,
    category: input.category,
    purpose: input.purpose,
    linkId: ids.linkId,
    platformVersionId: platformVersion.versionId,
    sha256: input.sha256,
    byteSize: intent.byteSize,
    contentType: platformVersion.contentType,
    fileName: intent.fileName,
    referenceId: ids.referenceId,
    holderId: ids.referenceHolder,
  }
}

async function completeNewAsset(
  kernel: AssetKernel,
  context: AssetContext,
  params: { intent: UploadIntentRecord; input: UploadCompleteInput; platformVersion: PlatformVersion },
): Promise<AccessResult> {
  const { intent, input, platformVersion } = params
  const assetId = `ast_${randomUUID()}`
  const linkId = `alv_${randomUUID()}`
  const referenceId = `ref_${randomUUID()}`
  const referenceHolder = referenceHolderId(referenceId)
  const libraryHolder = assetLibraryHolderId(assetId)
  const acquired: string[] = []
  try {
    for (const holderId of [libraryHolder, referenceHolder]) {
      await context.platform.acquireHold(kernel.caller(context), platformVersion.versionId, holderId)
      acquired.push(holderId)
    }
    const created = await context.assetStore.createAssetComplete(
      newAssetCompleteInput(context, params, { assetId, linkId, referenceId, referenceHolder }),
    )
    kernel.guard.log('assets.audit', {
      outcome: 'ok',
      action: completeAction,
      ...kernel.logFields(context, context.project.id),
      assetId: created.asset.id,
      uploadId: intent.id,
      versionId: platformVersion.versionId,
    })
    return {
      status: 201,
      body: {
        status: 'ok',
        asset: assetView(created.asset, [created.link], canWriteRole(context.membership.role)),
        version: versionView(created.link),
        reference: referenceView(created.reference),
      },
    }
  } catch (error) {
    await releaseHolds(kernel, context, platformVersion.versionId, acquired)
    if (error instanceof AssetStoreConflict) {
      const reloaded = await kernel.requireUploadIntent(context, intent.id, completeAction)
      if (reloaded.status === 'registered') {
        return kernel.registeredResponse(context, reloaded, input.sha256)
      }
      accessFail('ASSET_STATE_INCONSISTENT', '素材登记状态异常，请重试', 409, 'asset_state_conflict')
    }
    throw error
  }
}

type CurrentLink = {
  asset: Awaited<ReturnType<AssetKernel['loadAsset']>>
  links: VersionLinkRecord[]
  currentLink: VersionLinkRecord
}

async function existingTarget(
  kernel: AssetKernel,
  context: AssetContext,
  assetId: string,
): Promise<CurrentLink> {
  const asset = await kernel.loadAsset(context, assetId, completeAction)
  if (asset.projectId !== context.project.id) {
    kernel.denyAsset(context, completeAction, 'asset_owned_by_other_project', { assetId: asset.id })
  }
  const links = await kernel.assetLinks(context, asset.id)
  const currentLink = links.find((link) => link.id === asset.currentVersionLinkId) ?? null
  if (!currentLink) {
    accessFail(
      'ASSET_STATE_INCONSISTENT',
      '素材版本状态异常，请刷新后重试',
      409,
      'asset_missing_current_version',
    )
  }
  return { asset, links, currentLink }
}

async function completeExistingAsset(
  kernel: AssetKernel,
  context: AssetContext,
  params: { intent: UploadIntentRecord; input: UploadCompleteInput; platformVersion: PlatformVersion },
): Promise<AccessResult> {
  const { intent, input, platformVersion } = params
  const target = await existingTarget(kernel, context, input.assetId ?? '')
  const libraryHolder = assetLibraryHolderId(target.asset.id)
  await context.platform.acquireHold(kernel.caller(context), platformVersion.versionId, libraryHolder)
  const versionNumber = target.links.reduce((max, link) => Math.max(max, link.versionNumber), 0) + 1
  const linkId = `alv_${randomUUID()}`
  try {
    const result = await context.assetStore.addVersionComplete({
      uploadId: intent.id,
      workspaceId: context.workspace.id,
      ownerNamespace: context.entitlement.ownerNamespace,
      projectId: context.project.id,
      assetId: target.asset.id,
      expectedCurrentLinkId: target.asset.currentVersionLinkId,
      linkId,
      versionNumber,
      platformVersionId: platformVersion.versionId,
      sha256: input.sha256,
      byteSize: intent.byteSize,
      contentType: platformVersion.contentType,
      fileName: intent.fileName,
      releaseOutboxId: `obx_${randomUUID()}`,
      oldPlatformVersionId: target.currentLink.platformVersionId,
      libraryHolderId: libraryHolder,
    })
    await kernel.drainOutbox(context)
    return existingVersionResponse(kernel, context, {
      intent,
      platformVersion,
      target,
      resultLink: result.link,
    })
  } catch (error) {
    await releaseHolds(kernel, context, platformVersion.versionId, [libraryHolder])
    if (error instanceof AssetStoreConflict) {
      const reloaded = await kernel.requireUploadIntent(context, intent.id, completeAction)
      if (reloaded.status === 'registered') {
        return kernel.registeredResponse(context, reloaded, input.sha256)
      }
      accessFail('ASSET_VERSION_CONFLICT', '素材版本已变化，请刷新后重试', 409, 'asset_version_conflict')
    }
    throw error
  }
}

async function existingVersionResponse(
  kernel: AssetKernel,
  context: AssetContext,
  params: {
    intent: UploadIntentRecord
    platformVersion: PlatformVersion
    target: CurrentLink
    resultLink: VersionLinkRecord
  },
): Promise<AccessResult> {
  const { intent, platformVersion, target, resultLink } = params
  const updatedAsset =
    (await context.assetStore.assetById(
      target.asset.id,
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )) ?? target.asset
  const updatedLinks = await kernel.assetLinks(context, target.asset.id)
  const reference = await context.assetStore.referenceFor(
    context.project.id,
    target.asset.id,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  kernel.guard.log('assets.audit', {
    outcome: 'ok',
    action: 'complete_asset_upload_version',
    ...kernel.logFields(context, context.project.id),
    assetId: target.asset.id,
    uploadId: intent.id,
    versionId: platformVersion.versionId,
  })
  return {
    status: 201,
    body: {
      status: 'ok',
      asset: assetView(updatedAsset, updatedLinks, canWriteRole(context.membership.role)),
      version: versionView(resultLink),
      reference: reference === null ? null : referenceView(reference),
    },
  }
}

export async function createUpload(
  kernel: AssetKernel,
  route: AssetRoute,
  body: unknown,
): Promise<AccessResult> {
  const action = 'create_asset_upload'
  const context = await kernel.requireProject(route, action)
  kernel.requireWrite(context, action)
  const input = kernel.parseBody(parseUploadCreateBody(body), context, action)
  const upload = await context.platform.createUpload(kernel.caller(context), input, 'browser')
  const valid =
    upload.uploadGrant !== undefined &&
    upload.fileName === input.fileName &&
    normalizedContentType(upload.contentType) === input.contentType &&
    upload.byteSize === input.byteSize
  if (!valid)
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_upload_mismatch')
  await context.assetStore.createUploadIntent({
    id: upload.uploadId,
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    projectId: context.project.id,
    workbench: context.entitlement.workbench,
    createdByUserId: context.userId,
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.byteSize,
  })
  kernel.guard.log('assets.audit', {
    outcome: 'ok',
    action,
    ...kernel.logFields(context, context.project.id),
    uploadId: upload.uploadId,
  })
  return { status: 201, body: { status: 'ok', upload: uploadView(upload, true) } }
}

export async function getUpload(
  kernel: AssetKernel,
  route: AssetRoute,
  uploadId: string,
): Promise<AccessResult> {
  const action = 'read_asset_upload'
  const context = await kernel.requireProject(route, action)
  const intent = await kernel.requireUploadIntent(context, uploadId, action)
  const upload = await context.platform.getUpload(kernel.caller(context), intent.id)
  return { status: 200, body: { status: 'ok', upload: uploadView(upload, false) } }
}

export async function renewUploadGrant(
  kernel: AssetKernel,
  route: AssetRoute,
  uploadId: string,
): Promise<AccessResult> {
  const action = 'renew_asset_upload_grant'
  const context = await kernel.requireProject(route, action)
  kernel.requireWrite(context, action)
  const intent = await kernel.requireUploadIntent(context, uploadId, action)
  const upload = await context.platform.renewUploadGrant(kernel.caller(context), intent.id, 'browser')
  if (!upload.uploadGrant) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_upload_grant_missing')
  }
  return { status: 200, body: { status: 'ok', upload: uploadView(upload, true) } }
}

export async function completeUpload(
  kernel: AssetKernel,
  route: AssetRoute,
  uploadId: string,
  body: unknown,
): Promise<AccessResult> {
  const context = await kernel.requireProject(route, completeAction)
  kernel.requireWrite(context, completeAction)
  const input = kernel.parseBody(parseUploadCompleteBody(body), context, completeAction)
  const intent = await kernel.requireUploadIntent(context, uploadId, completeAction)
  if (intent.status === 'registered') return kernel.registeredResponse(context, intent, input.sha256)
  const completed = await context.platform.completeUpload(kernel.caller(context), intent.id, {
    sha256: input.sha256,
    byteSize: intent.byteSize,
  })
  const platformVersion = completed.version
  if (!platformVersionMatches(platformVersion, input, intent)) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_version_mismatch')
  }
  const params = { intent, input, platformVersion }
  return input.assetId === undefined
    ? completeNewAsset(kernel, context, params)
    : completeExistingAsset(kernel, context, params)
}
