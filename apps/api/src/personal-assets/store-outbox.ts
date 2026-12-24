import { randomUUID } from 'node:crypto'
import type { BusinessModels } from '@optisensus/database'
import type { PersonalAssetRecord, PersonalAssetScope } from './types.js'

export async function insertReleaseOutbox(
  client: BusinessModels,
  scope: PersonalAssetScope,
  platformVersionId: string,
  holderId: string,
  now: Date,
): Promise<void> {
  await client.assetHoldOutbox.create({
    data: {
      id: `obx_${randomUUID()}`,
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
}

export async function releaseEntryHolds(
  client: BusinessModels,
  scope: PersonalAssetScope,
  entry: PersonalAssetRecord,
  now: Date,
): Promise<void> {
  if (entry.assetVersionId) {
    await insertReleaseOutbox(client, scope, entry.assetVersionId, `personal-entry:${entry.id}`, now)
  }
  for (const reference of entry.references) {
    if (reference.assetVersionId) {
      await insertReleaseOutbox(client, scope, reference.assetVersionId, reference.holderId, now)
    }
  }
}
