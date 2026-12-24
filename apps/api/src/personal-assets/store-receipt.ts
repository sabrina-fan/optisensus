import { randomUUID } from 'node:crypto'
import type { BusinessModels } from '@optisensus/database'
import { snapshotDigest } from './canonical.js'
import { readState } from './store-snapshot.js'
import { receiptOfState, scopeWhere } from './store-records.js'
import type {
  PersonalAssetReceipt,
  PersonalAssetRecord,
  PersonalAssetScope,
  PersonalAssetSyncStateRecord,
} from './types.js'

export async function writeReceipt(
  client: BusinessModels,
  scope: PersonalAssetScope,
  entries: readonly PersonalAssetRecord[],
  now: Date,
  receiptId: string,
): Promise<{ receipt: PersonalAssetReceipt; state: PersonalAssetSyncStateRecord }> {
  const { digest, entryCount } = snapshotDigest(entries)
  const existing = await readState(client, scope)
  if (existing) {
    const updated = {
      revision: existing.revision + 1,
      digest,
      entryCount,
      receiptId,
      savedAt: now,
      updatedAt: now,
    }
    await client.personalAssetSyncState.update({ where: { id: existing.id }, data: updated })
    const state: PersonalAssetSyncStateRecord = {
      id: existing.id,
      revision: updated.revision,
      digest,
      entryCount,
      receiptId,
      savedAt: now.toISOString(),
    }
    return { receipt: receiptOfState(state, digest, entryCount), state }
  }
  const stateId = `pas_${randomUUID()}`
  await client.personalAssetSyncState.create({
    data: {
      id: stateId,
      ...scopeWhere(scope),
      revision: 1,
      digest,
      entryCount,
      receiptId,
      savedAt: now,
      createdAt: now,
      updatedAt: now,
    },
  })
  const state: PersonalAssetSyncStateRecord = {
    id: stateId,
    revision: 1,
    digest,
    entryCount,
    receiptId,
    savedAt: now.toISOString(),
  }
  return { receipt: receiptOfState(state, digest, entryCount), state }
}
