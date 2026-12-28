import { AccessError, type WorkbenchKind } from './access-policy.js'
import type { HoldOutboxRecord, OutboxLeaseFence } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'

export type AssetOutboxDrainDeps = {
  readonly assetStore: Pick<
    AssetStore,
    | 'markOutboxDone'
    | 'markOutboxAttempt'
    | 'referenceByHolder'
    | 'holderIsActive'
    | 'activatePendingReference'
    | 'markPendingReselect'
  >
  readonly platform: Pick<PlatformAssetsClient, 'acquireHold' | 'releaseHold'>
  readonly caller: { readonly ownerNamespace: string; readonly actorId: string }
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: WorkbenchKind
}

function fenceOf(row: HoldOutboxRecord): OutboxLeaseFence | undefined {
  if (row.leaseOwner === null) return undefined
  return { owner: row.leaseOwner, token: row.leaseToken }
}

function errorCodeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : undefined
}

async function markDone(deps: AssetOutboxDrainDeps, row: HoldOutboxRecord): Promise<boolean> {
  const fence = fenceOf(row)
  const changed = await deps.assetStore.markOutboxDone(row.id, fence === undefined ? undefined : { fence })
  return changed !== false
}

async function drainAcquire(deps: AssetOutboxDrainDeps, row: HoldOutboxRecord): Promise<'done' | 'pending'> {
  const reference = await deps.assetStore.referenceByHolder(
    row.holderId,
    deps.workspaceId,
    deps.ownerNamespace,
  )
  if (!reference || reference.state !== 'pending_hold') {
    return (await markDone(deps, row)) ? 'done' : 'pending'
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
    return (await markDone(deps, row)) ? 'done' : 'pending'
  } catch (error) {
    if (!(error instanceof AccessError) || error.code !== 'ASSET_VERSION_UNAVAILABLE') throw error
    await deps.assetStore.markPendingReselect({
      referenceId: reference.id,
      projectId: reference.projectId,
      assetId: reference.assetId,
      workspaceId: reference.workspaceId,
      ownerNamespace: reference.ownerNamespace,
    })
    return (await markDone(deps, row)) ? 'done' : 'pending'
  }
}

export async function drainAssetOutboxRow(
  deps: AssetOutboxDrainDeps,
  row: HoldOutboxRecord,
): Promise<'done' | 'pending'> {
  try {
    if (row.operation === 'acquire') return await drainAcquire(deps, row)
    if (
      await deps.assetStore.holderIsActive({
        workspaceId: deps.workspaceId,
        ownerNamespace: deps.ownerNamespace,
        workbench: deps.workbench,
        holderId: row.holderId,
        platformVersionId: row.platformVersionId,
      })
    ) {
      return (await markDone(deps, row)) ? 'done' : 'pending'
    }
    await deps.platform.releaseHold(deps.caller, row.platformVersionId, row.holderId)
    return (await markDone(deps, row)) ? 'done' : 'pending'
  } catch (error) {
    const fence = fenceOf(row)
    const code = errorCodeOf(error)
    await deps.assetStore.markOutboxAttempt(row.id, {
      ...(code === undefined ? {} : { errorCode: code }),
      ...(fence === undefined ? {} : { fence }),
    })
    return 'pending'
  }
}
