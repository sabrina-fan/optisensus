import { randomUUID } from 'node:crypto'
import type { AssetStore } from './asset-store.js'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.js'
import { drainCanvasReleasesBestEffort, type CanvasReleaseOutbox } from './canvas-resource-release.js'

export type CanvasReservation = CanvasReleaseOutbox & { owner: string; token: string }

type Storage = {
  assetStore: AssetStore
  platform: Pick<PlatformAssetsClient, 'releaseHold'>
  caller: PlatformCaller
  scope: { workspaceId: string; ownerNamespace: string; workbench: 'ic' }
}

const leaseMs = 120_000

export function reservationFor(
  owner: string,
  holderId: string,
  platformVersionId: string,
): CanvasReservation {
  return { owner, holderId, platformVersionId, outboxId: 'out_' + randomUUID(), token: randomUUID() }
}

function releaseRow({ scope }: Storage, row: CanvasReservation, id = row.outboxId) {
  return {
    id,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    platformVersionId: row.platformVersionId,
    holderId: row.holderId,
    operation: 'release' as const,
  }
}

export async function reserveCanvasHold(storage: Storage, row: CanvasReservation) {
  await storage.assetStore.enqueueReleaseOutbox(releaseRow(storage, row), {
    owner: row.owner,
    token: row.token,
    expiresAt: new Date(Date.now() + leaseMs),
  })
}

async function recoverLateHold(storage: Storage, row: CanvasReservation) {
  // Worker 可能已把原记录处理完。迟到持有使用同一持有者和独立补偿记录。
  const retry = releaseRow(storage, row, 'out_' + randomUUID())
  try {
    await storage.assetStore.enqueueReleaseOutbox(retry)
  } catch {
    // 尚未进入绑定事务，当前请求独占候选持有者。
    await storage.platform
      .releaseHold(storage.caller, row.platformVersionId, row.holderId)
      .catch(() => undefined)
    return
  }
  await drainCanvasReleasesBestEffort(storage, {
    projectOutbox: [{ ...row, outboxId: retry.id }],
    personalOutbox: [],
  })
}

export async function acquireReservedHold(
  storage: Storage,
  row: CanvasReservation,
  acquire: () => Promise<void>,
  conflict: () => never,
) {
  try {
    await acquire()
  } finally {
    // 平台回执失败也可能已建立持有。只在本次请求仍拥有租约时允许进入事务。
    const now = new Date()
    const valid = await storage.assetStore
      .renewOutboxLease(row.outboxId, row.owner, now, new Date(now.getTime() + leaseMs), row.token)
      .catch(() => false)
    if (!valid) {
      await recoverLateHold(storage, row)
      conflict()
    }
  }
}

export async function compensateReservations(storage: Storage, rows: readonly CanvasReservation[]) {
  for (const row of rows) {
    await storage.assetStore.releaseOutboxLease(row.outboxId, row.owner, row.token).catch(() => undefined)
  }
  // 事务成功但应答丢失时，回收器会复核当前有效的持有者。
  await drainCanvasReleasesBestEffort(storage, { projectOutbox: [...rows], personalOutbox: [] })
}
