import { authorizeCanvasSource, releaseUncommitted } from './asset-canvas-source.js'
import type { CanvasDatabaseService } from './canvas-database.service.js'
import { randomUUID } from 'node:crypto'
import { accessFail, type AccessResult } from './access-policy.js'
import type { AssetContext, AssetKernel } from './asset-kernel.js'
import { parseReplaceAssetBody, type ReplaceAssetInput } from './asset-policy.js'
import type { AssetRecord, ReferenceRecord, VersionLinkRecord } from './asset-records.js'
import { AssetStoreConflict } from './asset-store.js'
import { referenceView, type AssetRoute } from './asset-views.js'

const replaceAction = 'replace_asset_reference'

function denyCandidate(kernel: AssetKernel, context: AssetContext, reason: string): never {
  kernel.denyAsset(context, replaceAction, reason, {
    code: 'ASSET_CANDIDATE_FORBIDDEN',
    message: '候选素材不存在、未登记或无权使用',
  })
}

async function activeAssetFor(
  kernel: AssetKernel,
  context: AssetContext,
  link: VersionLinkRecord,
): Promise<boolean> {
  const asset = await context.assetStore.assetById(
    link.assetId,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  return asset !== null && asset.status === 'active'
}

async function candidateByVersion(
  kernel: AssetKernel,
  context: AssetContext,
  versionId: string,
): Promise<VersionLinkRecord> {
  const link = await context.assetStore.versionLinkByPlatformId(
    versionId,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  if (!link) denyCandidate(kernel, context, 'candidate_not_registered')
  const active = await activeAssetFor(kernel, context, link)
  if (!active) denyCandidate(kernel, context, 'candidate_unavailable')
  return link
}

async function candidateBySha256(
  kernel: AssetKernel,
  context: AssetContext,
  sha256: string,
): Promise<VersionLinkRecord> {
  const links = await context.assetStore.versionLinksBySha256(
    sha256,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  const activeLinks: VersionLinkRecord[] = []
  for (const link of links) {
    if (await activeAssetFor(kernel, context, link)) activeLinks.push(link)
  }
  if (activeLinks.length === 0) denyCandidate(kernel, context, 'candidate_not_registered')
  if (activeLinks.length > 1) {
    kernel.denyAsset(context, replaceAction, 'candidate_ambiguous', {
      code: 'ASSET_CANDIDATE_AMBIGUOUS',
      message: '候选摘要匹配多个素材版本，请指定版本',
      status: 409,
    })
  }
  return activeLinks[0]!
}

async function resolveCandidate(
  kernel: AssetKernel,
  context: AssetContext,
  input: ReplaceAssetInput,
): Promise<VersionLinkRecord> {
  if (input.candidateVersionId !== undefined) {
    return candidateByVersion(kernel, context, input.candidateVersionId)
  }
  if (input.candidateSha256 === undefined) {
    accessFail('INVALID_INPUT', '请求参数不合法', 400, 'candidate_missing')
  }
  return candidateBySha256(kernel, context, input.candidateSha256)
}

async function activeReferenceFor(
  kernel: AssetKernel,
  context: AssetContext,
  asset: AssetRecord,
): Promise<ReferenceRecord> {
  const reference = await context.assetStore.referenceFor(
    context.project.id,
    asset.id,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  if (!reference) {
    kernel.denyAsset(context, replaceAction, 'reference_missing', {
      code: 'ASSET_REFERENCE_FORBIDDEN',
      message: '素材引用不存在或无权访问',
      assetId: asset.id,
    })
  }
  if (reference.state !== 'active') {
    accessFail('ASSET_REFERENCE_INACTIVE', '素材引用未激活，请先补登或重新选择', 409, 'reference_inactive')
  }
  return reference
}

async function commitReplacement(
  kernel: AssetKernel,
  context: AssetContext,
  params: {
    asset: AssetRecord
    reference: ReferenceRecord
    candidate: VersionLinkRecord
    expectedVersion: string
  },
): Promise<AccessResult> {
  const { asset, reference, candidate, expectedVersion } = params
  const result = await context.assetStore.replaceReference({
    referenceId: reference.id,
    assetId: asset.id,
    projectId: context.project.id,
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    expectedPlatformVersionId: expectedVersion,
    versionLinkId: candidate.id,
    platformVersionId: candidate.platformVersionId,
    outboxId: `obx_${randomUUID()}`,
    oldPlatformVersionId: reference.platformVersionId,
    holderId: reference.holderId,
  })
  await kernel.drainOutbox(context)
  kernel.guard.log('assets.audit', {
    outcome: 'ok',
    action: replaceAction,
    ...kernel.logFields(context, context.project.id),
    assetId: asset.id,
    referenceId: reference.id,
    versionId: candidate.platformVersionId,
  })
  return { status: 200, body: { status: 'ok', reference: referenceView(result.reference) } }
}

export async function replaceAsset(
  kernel: AssetKernel,
  route: AssetRoute,
  assetId: string,
  body: unknown,
  canvases?: CanvasDatabaseService,
): Promise<AccessResult> {
  const context = await kernel.requireProject(route, replaceAction)
  kernel.requireWrite(context, replaceAction)
  const input = kernel.parseBody(parseReplaceAssetBody(body), context, replaceAction)
  const asset = await kernel.loadAsset(context, assetId, replaceAction)
  const reference = await activeReferenceFor(kernel, context, asset)
  const candidate = await resolveCandidate(kernel, context, input)
  const recheck = await authorizeCanvasSource(kernel, canvases, route, context, {
    link: candidate,
    action: replaceAction,
  })
  const expectedVersion = input.expectedCurrentVersionId ?? reference.platformVersionId
  if (recheck && expectedVersion !== reference.platformVersionId) return replacementConflict()
  if (candidate.platformVersionId === reference.platformVersionId) {
    return { status: 200, body: { status: 'ok', reference: referenceView(reference) } }
  }
  await context.platform.acquireHold(kernel.caller(context), candidate.platformVersionId, reference.holderId)
  try {
    await recheck?.()
    return await commitReplacement(kernel, context, { asset, reference, candidate, expectedVersion })
  } catch (error) {
    if (recheck) await releaseUncommitted(kernel, context, candidate.platformVersionId, reference.holderId)
    else
      await context.platform
        .releaseHold(kernel.caller(context), candidate.platformVersionId, reference.holderId)
        .catch(() => undefined)
    if (error instanceof AssetStoreConflict) return replacementConflict()
    throw error
  }
}

function replacementConflict(): never {
  return accessFail('ASSET_REPLACE_CONFLICT', '素材引用已变化，请刷新后重试', 409, 'replace_conflict')
}
