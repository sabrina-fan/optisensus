import { randomUUID } from 'node:crypto'
import type { PlatformAssetsClient } from './platform-assets.client.js'
import { AccessError } from './access-policy.js'
import type { AssetContext, AssetKernel } from './asset-kernel.js'
import {
  referenceHolderId,
  type AssetRecord,
  type ReferenceRecord,
  type VersionLinkRecord,
} from './asset-records.js'
import type { DraftReferenceInput } from './draft-policy.js'
import type { DraftReferenceRecord } from './draft-records.js'
import { draftFail } from './draft-context.js'

type DraftTarget = { asset: AssetRecord; link: VersionLinkRecord }

async function loadTargetAsset(
  kernel: AssetKernel,
  context: AssetContext,
  assetId: string,
  action: string,
): Promise<AssetRecord> {
  try {
    return await kernel.loadAsset(context, assetId, action)
  } catch (error) {
    if (error instanceof AccessError) {
      draftFail(
        'DRAFT_REFERENCE_UNAVAILABLE',
        '素材不存在、已删除或无权访问，请重新选择',
        409,
        'draft_reference_unavailable',
      )
    }
    throw error
  }
}

async function selectTargetLink(
  kernel: AssetKernel,
  context: AssetContext,
  asset: AssetRecord,
  versionId: string | undefined,
): Promise<VersionLinkRecord> {
  const links = await kernel.assetLinks(context, asset.id)
  const link =
    versionId === undefined
      ? (links.find((entry) => entry.id === asset.currentVersionLinkId) ?? links.at(-1) ?? null)
      : (links.find((entry) => entry.platformVersionId === versionId) ?? null)
  if (!link) {
    draftFail(
      'DRAFT_REFERENCE_UNAVAILABLE',
      '素材版本不存在或不可用，请重新选择',
      409,
      'draft_version_unavailable',
    )
  }
  return link
}

async function existingReferenceFor(
  context: AssetContext,
  asset: AssetRecord,
): Promise<ReferenceRecord | null> {
  const existing = await context.assetStore.referenceFor(
    context.project.id,
    asset.id,
    context.workspace.id,
    context.entitlement.ownerNamespace,
  )
  if (existing?.state === 'released') {
    draftFail('REFERENCE_NEEDS_RESELECT', '素材引用已释放，请重新选择素材', 409, 'draft_reference_released')
  }
  return existing
}

async function createReferenceInState(
  context: AssetContext,
  target: DraftTarget,
  state: 'active' | 'pending_hold' | 'needs_reselect',
  ids?: { referenceId: string; holderId: string },
): Promise<ReferenceRecord> {
  const referenceId = ids?.referenceId ?? `ref_${randomUUID()}`
  const holderId = ids?.holderId ?? referenceHolderId(referenceId)
  const input = {
    id: referenceId,
    assetId: target.asset.id,
    versionLinkId: target.link.id,
    platformVersionId: target.link.platformVersionId,
    projectId: context.project.id,
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    holderId,
    state,
  }
  if (state === 'pending_hold') {
    try {
      return await context.assetStore.createPendingReference({
        ...input,
        state: 'pending_hold',
        outboxId: `obx_${randomUUID()}`,
      })
    } catch (error) {
      const raced = await existingReferenceFor(context, target.asset)
      if (raced) return raced
      throw error
    }
  }
  try {
    return await context.assetStore.createReference(input)
  } catch (error) {
    const raced = await existingReferenceFor(context, target.asset)
    if (raced) return raced
    throw error
  }
}

async function acquireDraftReference(
  kernel: AssetKernel,
  context: AssetContext,
  target: DraftTarget,
  action: string,
  platform: PlatformAssetsClient,
): Promise<ReferenceRecord> {
  const referenceId = `ref_${randomUUID()}`
  const holderId = referenceHolderId(referenceId)
  try {
    await platform.acquireHold(kernel.caller(context), target.link.platformVersionId, holderId)
  } catch (error) {
    const ids = { referenceId, holderId }
    if (error instanceof AccessError && error.code === 'PLATFORM_UNAVAILABLE') {
      const pending = await createReferenceInState(context, target, 'pending_hold', ids)
      draftAuditAction(context, action, 'pending_hold', pending.id)
      return pending
    }
    if (error instanceof AccessError && error.code === 'ASSET_VERSION_UNAVAILABLE') {
      const reselect = await createReferenceInState(context, target, 'needs_reselect', ids)
      draftAuditAction(context, action, 'needs_reselect', reselect.id)
      return reselect
    }
    throw error
  }
  try {
    const created = await createReferenceInState(context, target, 'active', { referenceId, holderId })
    draftAuditAction(context, action, 'active', created.id)
    return created
  } catch (error) {
    await platform
      .releaseHold(kernel.caller(context), target.link.platformVersionId, holderId)
      .catch(() => undefined)
    throw error
  }
}

function draftAuditAction(context: AssetContext, action: string, outcome: string, referenceId: string): void {
  console.log(
    JSON.stringify({
      event: 'drafts.reference',
      outcome,
      action,
      userId: context.userId,
      workspaceId: context.workspace.id,
      workbench: context.entitlement.workbench,
      projectId: context.project.id,
      referenceId,
    }),
  )
}

async function ensureReference(
  kernel: AssetKernel,
  context: AssetContext,
  target: DraftTarget,
  action: string,
): Promise<ReferenceRecord> {
  const existing = await existingReferenceFor(context, target.asset)
  if (existing) return existing
  return acquireDraftReference(kernel, context, target, action, context.platform)
}

export async function resolveDraftReferences(
  kernel: AssetKernel,
  context: AssetContext,
  inputs: readonly DraftReferenceInput[],
  action: string,
): Promise<ReferenceRecord[]> {
  const references: ReferenceRecord[] = []
  for (const input of inputs) {
    const asset = await loadTargetAsset(kernel, context, input.assetId, action)
    const link = await selectTargetLink(kernel, context, asset, input.versionId)
    references.push(await ensureReference(kernel, context, { asset, link }, action))
  }
  return references
}

export function buildDraftReferenceRows(
  context: AssetContext,
  draftId: string,
  draftVersionId: string,
  references: readonly ReferenceRecord[],
): DraftReferenceRecord[] {
  const now = new Date().toISOString()
  return references.map((reference, index) => ({
    id: `dref_${randomUUID()}`,
    draftId,
    draftVersionId,
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    workbench: context.entitlement.workbench,
    projectId: context.project.id,
    position: index,
    assetId: reference.assetId,
    referenceId: reference.id,
    createdAt: now,
  }))
}
