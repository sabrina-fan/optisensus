import { AccessError } from './access-policy.js'
import type { HoldOutboxRecord } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'

export type AssetOutboxDrainDeps = {
  readonly assetStore: Pick<
    AssetStore,
    | 'markOutboxDone'
    | 'markOutboxAttempt'
    | 'referenceByHolder'
    | 'activatePendingReference'
    | 'markPendingReselect'
  >
  readonly platform: Pick<PlatformAssetsClient, 'acquireHold' | 'releaseHold'>
  readonly caller: { readonly ownerNamespace: string; readonly actorId: string }
  readonly workspaceId: string
  readonly ownerNamespace: string
}

async function drainAcquire(deps: AssetOutboxDrainDeps, row: HoldOutboxRecord): Promise<'done'> {
  const reference = await deps.assetStore.referenceByHolder(
    row.holderId,
    deps.workspaceId,
    deps.ownerNamespace,
  )
  if (!reference || reference.state !== 'pending_hold') {
    await deps.assetStore.markOutboxDone(row.id)
    return 'done'
  }
  try {
    await deps.platform.acquireHold(deps.caller, row.platformVersionId, row.holderId)
    await deps.assetStore.activatePendingReference({
      referenceId: reference.id,
      projectId: reference.projectId,
      assetId: reference.assetId,
      workspaceId: reference.workspaceId,
      ownerNamespace: reference.ownerNamespace,
    })
    await deps.assetStore.markOutboxDone(row.id)
    return 'done'
  } catch (error) {
    if (!(error instanceof AccessError) || error.code !== 'ASSET_VERSION_UNAVAILABLE') throw error
    await deps.assetStore.markPendingReselect({
      referenceId: reference.id,
      projectId: reference.projectId,
      assetId: reference.assetId,
      workspaceId: reference.workspaceId,
      ownerNamespace: reference.ownerNamespace,
    })
    await deps.assetStore.markOutboxDone(row.id)
    return 'done'
  }
}

export async function drainAssetOutboxRow(
  deps: AssetOutboxDrainDeps,
  row: HoldOutboxRecord,
): Promise<'done' | 'pending'> {
  try {
    if (row.operation === 'acquire') {
      await drainAcquire(deps, row)
      return 'done'
    }
    await deps.platform.releaseHold(deps.caller, row.platformVersionId, row.holderId)
    await deps.assetStore.markOutboxDone(row.id)
    return 'done'
  } catch {
    await deps.assetStore.markOutboxAttempt(row.id)
    return 'pending'
  }
}
