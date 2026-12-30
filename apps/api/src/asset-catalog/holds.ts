import { randomUUID } from 'node:crypto'
import type { BusinessModels } from '@optisensus/database'
import { insertOutbox } from '../asset-store-tx.js'
import { writeHoldInTransaction } from '../hold-outbox.js'
import { drainAssetOutboxRow } from '../asset-outbox-drain.js'
import { acquirePersonalHold } from '../personal-assets/storage.js'
import { conflict, type CatalogContext } from './policy.js'

type Scope = { workspaceId: string; ownerNamespace: string; userId: string }
export function releaseRow(db: BusinessModels, scope: Scope, holderId: string, platformVersionId: string) {
  return insertOutbox(db, {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    id: 'out_' + randomUUID(),
    holderId,
    platformVersionId,
    operation: 'release',
  })
}
export async function flush(ctx: CatalogContext, row: Awaited<ReturnType<typeof releaseRow>>) {
  await drainAssetOutboxRow(
    {
      assetStore: ctx.assetStore,
      platform: ctx.platform,
      workspaceId: row.workspaceId,
      ownerNamespace: row.ownerNamespace,
      workbench: ctx.actor.workbench,
      caller: { actorId: ctx.actor.userId, ownerNamespace: row.ownerNamespace },
    },
    row,
  ).catch(() => undefined)
}

// 在申请持有之前登记带租约的补偿。绑定与取消补偿在同一事务完成。
export async function reserve(ctx: CatalogContext, holderId: string, platformVersionId: string) {
  const { db, actor, platform } = ctx
  const { workspaceId, ownerNamespace, userId: actorId } = actor
  const fence = { owner: randomUUID(), token: randomUUID() }
  const row = await insertOutbox(
    db,
    {
      id: 'out_' + randomUUID(),
      workspaceId,
      ownerNamespace,
      holderId,
      platformVersionId,
      operation: 'release',
    },
    { ...fence, expiresAt: new Date(Date.now() + 120000) },
  )
  const bind = async (tx: BusinessModels) => {
    if (
      !(await writeHoldInTransaction(tx.assetHoldOutbox, { id: row.id }, fence, {
        kind: 'done',
        now: new Date(),
      }))
    )
      conflict()
  }
  const cancel = async () => {
    const pending = await db.assetHoldOutbox.findFirst({
      where: { id: row.id, status: 'pending', leaseToken: fence.token },
    })
    if (pending) await flush(ctx, row)
  }
  try {
    await acquirePersonalHold(platform, { actorId, ownerNamespace }, platformVersionId, holderId)
    if (
      !(await ctx.assetStore.renewOutboxLease(
        row.id,
        fence.owner,
        new Date(),
        new Date(Date.now() + 120000),
        fence.token,
      ))
    ) {
      await flush(ctx, await releaseRow(db, actor, holderId, platformVersionId))
      conflict()
    }
    return { bind, cancel }
  } catch (error) {
    await cancel()
    throw error
  }
}
