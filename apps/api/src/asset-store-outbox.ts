import type { ConnectedBusinessClient } from '@optisensus/database'
import { toHoldOutboxRecord, type HoldOutboxRecord } from './asset-records.js'

export function outboxStoreOperations(assetsClient: ConnectedBusinessClient) {
  return {
    async pendingOutbox(workspaceId: string, ownerNamespace: string): Promise<HoldOutboxRecord[]> {
      const rows = await assetsClient.assetHoldOutbox.findMany({
        where: { workspaceId, ownerNamespace, status: 'pending' },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toHoldOutboxRecord)
    },

    async markOutboxDone(outboxId: string): Promise<void> {
      const now = new Date()
      await assetsClient.assetHoldOutbox.updateMany({
        where: { id: outboxId, status: 'pending' },
        data: { status: 'done', completedAt: now, updatedAt: now },
      })
    },

    async markOutboxAttempt(outboxId: string): Promise<void> {
      await assetsClient.assetHoldOutbox.updateMany({
        where: { id: outboxId, status: 'pending' },
        data: { attempts: { increment: 1 }, updatedAt: new Date() },
      })
    },
  }
}
