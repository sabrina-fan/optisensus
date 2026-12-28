import type { ConnectedBusinessClient } from '@optisensus/database'
import type { WorkbenchKind } from './access-policy.js'
import { toHoldOutboxRecord, type OutboxLeaseFence } from './asset-records.js'
import { holdOutbox } from './hold-outbox.js'

export function outboxStoreOperations(assetsClient: ConnectedBusinessClient) {
  const store = holdOutbox(
    assetsClient.assetHoldOutbox,
    (run) => assetsClient.$transaction((tx) => run(tx.assetHoldOutbox)),
    toHoldOutboxRecord,
  )
  return {
    holderIsActive: (input: {
      workspaceId: string
      ownerNamespace: string
      workbench: WorkbenchKind
      holderId: string
      platformVersionId: string
    }) =>
      assetsClient.$transaction(async (tx) => {
        const project = await tx.assetReference.findFirst({
          where: {
            workspaceId: input.workspaceId,
            ownerNamespace: input.ownerNamespace,
            holderId: input.holderId,
            platformVersionId: input.platformVersionId,
            state: 'active',
          },
          select: { id: true },
        })
        if (project) return true
        const [personal] = await tx.$queryRaw<{ column1: boolean }[]>`
          VALUES (business.ic_personal_holder_active(
            ${input.workspaceId},
            ${input.ownerNamespace},
            ${input.workbench},
            ${input.holderId},
            ${input.platformVersionId}
          ))
        `
        return personal?.column1 === true
      }),
    pendingOutbox: (workspaceId: string, ownerNamespace: string) =>
      store.pending({ workspaceId, ownerNamespace }),
    claimableOutbox: store.claimableOutbox,
    claimOutboxLease: store.claimOutboxLease,
    renewOutboxLease: store.renewOutboxLease,
    releaseOutboxLease: (id: string, owner: string, token?: string | null) =>
      store.releaseOutboxLease(id, owner, new Date(), token),
    markOutboxDone: (id: string, options?: { readonly now?: Date; readonly fence?: OutboxLeaseFence }) =>
      store.markOutboxDone(id, options?.now ?? new Date(), options),
    markOutboxAttempt: (
      id: string,
      options?: { readonly now?: Date; readonly errorCode?: string; readonly fence?: OutboxLeaseFence },
    ) => store.markOutboxAttempt(id, options?.now ?? new Date(), options),
    requeueOutbox: store.requeueOutbox,
  }
}
