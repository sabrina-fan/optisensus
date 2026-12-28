import { randomUUID } from 'node:crypto'
import type { BusinessModels } from '@optisensus/database'
import type { PersonalAssetHoldOutboxRecord, PersonalAssetRecord, PersonalAssetScope } from './types.js'

export async function insertReleaseOutbox(
  client: BusinessModels,
  scope: Pick<PersonalAssetScope, 'workspaceId' | 'ownerNamespace'>,
  platformVersionId: string,
  holderId: string,
  now: Date,
): Promise<PersonalAssetHoldOutboxRecord> {
  const id = `obx_${randomUUID()}`
  await client.assetHoldOutbox.create({
    data: {
      id,
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      platformVersionId,
      holderId,
      operation: 'release',
      status: 'pending',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    },
  })
  return {
    id,
    platformVersionId,
    holderId,
    leaseOwner: null,
    leaseToken: null,
  }
}

export async function releaseEntryHolds(
  client: BusinessModels,
  scope: PersonalAssetScope,
  entry: PersonalAssetRecord,
  now: Date,
): Promise<PersonalAssetHoldOutboxRecord[]> {
  const rows: PersonalAssetHoldOutboxRecord[] = []
  if (entry.assetVersionId) {
    rows.push(
      await insertReleaseOutbox(client, scope, entry.assetVersionId, `personal-entry:${entry.id}`, now),
    )
  }
  for (const reference of entry.references) {
    if (reference.assetVersionId) {
      rows.push(await insertReleaseOutbox(client, scope, reference.assetVersionId, reference.holderId, now))
    }
  }
  return rows
}
