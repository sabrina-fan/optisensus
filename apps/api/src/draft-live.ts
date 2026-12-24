import { AccessError } from './access-policy.js'
import type { AssetContext, AssetKernel } from './asset-kernel.js'
import type { AssetRecord, ReferenceRecord } from './asset-records.js'
import { draftFail } from './draft-context.js'
import type { DraftReferenceRecord } from './draft-records.js'

export type DraftLiveReference = {
  draftReference: DraftReferenceRecord
  live: ReferenceRecord | null
  asset: AssetRecord | null
  state: string
}

function effectiveState(live: ReferenceRecord | null, asset: AssetRecord | null): string {
  if (!live || live.state === 'released') return 'released'
  if (live.state === 'active' && (!asset || asset.status !== 'active')) return 'needs_reselect'
  return live.state
}

export async function liveDraftReferences(
  context: AssetContext,
  draftReferences: readonly DraftReferenceRecord[],
): Promise<DraftLiveReference[]> {
  const result: DraftLiveReference[] = []
  for (const draftReference of draftReferences) {
    const live = await context.assetStore.referenceById(
      draftReference.referenceId,
      draftReference.projectId,
      draftReference.assetId,
      draftReference.workspaceId,
      draftReference.ownerNamespace,
    )
    const asset = await context.assetStore.assetById(
      draftReference.assetId,
      context.workspace.id,
      context.entitlement.ownerNamespace,
    )
    result.push({
      draftReference,
      live,
      asset,
      state: effectiveState(live, asset),
    })
  }
  return result
}

export async function markNeedsReselect(context: AssetContext, entry: DraftLiveReference): Promise<void> {
  if (!entry.live || entry.live.state === 'needs_reselect') return
  await context.assetStore.setReferenceState(
    {
      referenceId: entry.live.id,
      projectId: entry.live.projectId,
      assetId: entry.live.assetId,
      workspaceId: entry.live.workspaceId,
      ownerNamespace: entry.live.ownerNamespace,
    },
    'needs_reselect',
  )
}

function failNeedsReselect(message?: string): never {
  return draftFail(
    'REFERENCE_NEEDS_RESELECT',
    message ?? '存在需重新选择的引用，请重新选择素材后保存新版本',
    409,
    'draft_reference_needs_reselect',
  )
}

async function verifyPlatformVersions(
  kernel: AssetKernel,
  context: AssetContext,
  entries: readonly DraftLiveReference[],
): Promise<void> {
  for (const entry of entries) {
    if (!entry.live) failNeedsReselect()
    try {
      const version = await context.platform.getVersion(kernel.caller(context), entry.live.platformVersionId)
      if (version.status !== 'ready') {
        await markNeedsReselect(context, entry)
        failNeedsReselect('素材正在删除或已不可用，请重新选择素材后保存新版本')
      }
    } catch (error) {
      if (error instanceof AccessError && error.code === 'ASSET_VERSION_UNAVAILABLE') {
        await markNeedsReselect(context, entry)
        failNeedsReselect('素材已缺失或权限变化，请重新选择素材后保存新版本')
      }
      throw error
    }
  }
}

export async function ensureDraftReferencesReady(
  kernel: AssetKernel,
  context: AssetContext,
  draftReferences: readonly DraftReferenceRecord[],
  checkPlatform: boolean,
): Promise<DraftLiveReference[]> {
  const entries = await liveDraftReferences(context, draftReferences)
  if (entries.some((entry) => entry.state === 'needs_reselect' || entry.state === 'released')) {
    failNeedsReselect()
  }
  if (entries.some((entry) => entry.state === 'pending_hold')) {
    draftFail(
      'REFERENCE_PENDING_CONFIRMATION',
      '存在待确认引用，请等待中台恢复补登完成后再发布或渲染',
      409,
      'draft_reference_pending',
    )
  }
  if (checkPlatform) await verifyPlatformVersions(kernel, context, entries)
  return entries
}
