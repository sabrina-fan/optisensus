import type { BusinessModels } from '@optisensus/database'
import type { JmScope } from './jm-store-types.js'

export async function insertReleaseOutbox(
  client: Pick<BusinessModels, 'jmHoldOutbox'>,
  input: {
    id: string
    scope: JmScope
    platformVersionId: string
    holderId: string
    now: Date
  },
): Promise<void> {
  await client.jmHoldOutbox.create({
    data: {
      id: input.id,
      workspaceId: input.scope.workspaceId,
      ownerNamespace: input.scope.ownerNamespace,
      workbench: input.scope.workbench,
      platformVersionId: input.platformVersionId,
      holderId: input.holderId,
      operation: 'release',
      status: 'pending',
      attempts: 0,
      createdAt: input.now,
      updatedAt: input.now,
      completedAt: null,
    },
  })
}
