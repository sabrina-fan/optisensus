import { randomUUID } from 'node:crypto'
import type { BusinessModels } from '@optisensus/database'
import { readActiveEntries } from './store-snapshot.js'
import { insertReleaseOutbox } from './store-outbox.js'
import { toReferenceRecord } from './store-records.js'
import { writeReceipt } from './store-receipt.js'
import type {
  PersonalAssetReceipt,
  PersonalAssetReferenceRecord,
  PersonalAssetScope,
  PersonalAssetSyncStateRecord,
} from './types.js'

export type ReleasedReferencesResult = {
  references: PersonalAssetReferenceRecord[]
  receipts: Array<{ userId: string; receipt: PersonalAssetReceipt }>
  state: PersonalAssetSyncStateRecord | null
}

type ReleaseByTargetsInput = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'ic'
  targets: string[]
  now: Date
}

export async function releaseReferencesByTargetsOp(
  client: { $transaction<T>(fn: (tx: BusinessModels) => Promise<T>): Promise<T> },
  input: ReleaseByTargetsInput,
): Promise<ReleasedReferencesResult> {
  if (input.targets.length === 0) return { references: [], receipts: [], state: null }
  return client.$transaction(async (tx) => {
    const base = {
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      workbench: input.workbench,
    }
    const rows = await tx.personalAssetReference.findMany({
      where: { ...base, target: { in: input.targets }, state: 'active' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
    if (rows.length === 0) return { references: [], receipts: [], state: null }
    await tx.personalAssetReference.updateMany({
      where: { ...base, target: { in: input.targets }, state: 'active' },
      data: { state: 'released', updatedAt: input.now },
    })
    const userIds = new Set<string>()
    for (const row of rows) {
      const userId = typeof row.userId === 'string' ? row.userId : ''
      if (userId.length === 0) continue
      userIds.add(userId)
      const versionId = typeof row.assetVersionId === 'string' ? row.assetVersionId : ''
      const holderId = typeof row.holderId === 'string' ? row.holderId : ''
      if (versionId && holderId) {
        await insertReleaseOutbox(tx, { ...base, userId }, versionId, holderId, input.now)
      }
    }
    const receipts: Array<{
      userId: string
      receipt: PersonalAssetReceipt
    }> = []
    let latestState: PersonalAssetSyncStateRecord | null = null
    for (const userId of [...userIds].sort()) {
      const scope: PersonalAssetScope = { ...base, userId }
      const entries = await readActiveEntries(tx, scope)
      const written = await writeReceipt(tx, scope, entries, input.now, `prc_${randomUUID()}`)
      receipts.push({ userId, receipt: written.receipt })
      latestState = written.state
    }
    const released = await tx.personalAssetReference.findMany({
      where: { ...base, target: { in: input.targets }, state: 'released' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
    return { references: released.map(toReferenceRecord), receipts, state: latestState }
  })
}
