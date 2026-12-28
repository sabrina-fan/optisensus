import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import type { OutboxLeaseFence } from '../asset-records.js'
import { holdOutbox } from '../hold-outbox.js'
import { snapshotDigest } from './canonical.js'
import {
  createEntriesOp,
  createReferenceOp,
  deleteReferenceOp,
  releaseReferenceOp,
  reviveReferenceOp,
  type CreateEntriesResult,
  type ReferenceMutationResult,
} from './store-create.js'
import { releaseReferencesByTargetsOp, type ReleasedReferencesResult } from './store-release.js'
import { readActiveEntries, readEntry, readState } from './store-snapshot.js'
import { scopeWhere, toOutboxRecord, toReferenceRecord, receiptOfState } from './store-records.js'
import { applySyncOp, updateEntryOp, type SyncResult, type UpdateEntryResult } from './store-sync.js'
import type {
  PersonalAssetEntryPatch,
  PersonalAssetEntryWrite,
  PersonalAssetHoldOutboxRecord,
  PersonalAssetReceipt,
  PersonalAssetRecord,
  PersonalAssetReferenceInput,
  PersonalAssetReferenceRecord,
  PersonalAssetScope,
  PersonalAssetSyncStateRecord,
} from './types.js'

export type { CreateEntriesResult }

type PersonalAssetSnapshot = {
  entries: PersonalAssetRecord[]
  receipt: PersonalAssetReceipt
  state: PersonalAssetSyncStateRecord | null
}

export type PersonalOutboxClaimInput = {
  scope: PersonalAssetScope
  id: string
  owner: string
  now: Date
  expiresAt: Date
  ignoreBackoff?: boolean
}

export type PersonalOutboxResultOptions = {
  now?: Date
  fence?: OutboxLeaseFence
}

type PersonalOutboxAttemptOptions = PersonalOutboxResultOptions & {
  errorCode?: string
}

const personalOutboxPrefixes = [
  { holderId: { startsWith: 'personal-ref:' } },
  { holderId: { startsWith: 'personal-entry:' } },
]

export type PersonalAssetStore = {
  snapshot(scope: PersonalAssetScope): Promise<PersonalAssetSnapshot>
  entry(scope: PersonalAssetScope, entryId: string): Promise<PersonalAssetRecord | null>
  activeReference(
    scope: PersonalAssetScope,
    entryId: string,
    target: string,
  ): Promise<PersonalAssetReferenceRecord | null>
  referenceByTarget(
    scope: PersonalAssetScope,
    entryId: string,
    target: string,
  ): Promise<PersonalAssetReferenceRecord | null>
  createEntries(input: {
    scope: PersonalAssetScope
    entries: PersonalAssetEntryWrite[]
    now: Date
    receiptId: string
  }): Promise<CreateEntriesResult>
  createReference(input: {
    scope: PersonalAssetScope
    reference: PersonalAssetReferenceInput
    now: Date
    receiptId: string
  }): Promise<ReferenceMutationResult>
  reviveReference(input: {
    scope: PersonalAssetScope
    referenceId: string
    entryId: string
    target: string
    assetVersionId: string | null
    holderId: string
    expectedGeneration: number
    generation: number
    now: Date
    receiptId: string
  }): Promise<ReferenceMutationResult>
  releaseReference(input: {
    scope: PersonalAssetScope
    entryId: string
    referenceId: string
    now: Date
    receiptId: string
  }): Promise<ReferenceMutationResult | null>
  deleteReference(input: { scope: PersonalAssetScope; referenceId: string }): Promise<void>
  releaseReferencesByTargets(input: {
    workspaceId: string
    ownerNamespace: string
    workbench: 'ic'
    targets: string[]
    now: Date
  }): Promise<ReleasedReferencesResult>
  updateEntry(input: {
    scope: PersonalAssetScope
    entryId: string
    patch: PersonalAssetEntryPatch
    now: Date
    receiptId: string
  }): Promise<UpdateEntryResult | null>
  sync(input: {
    scope: PersonalAssetScope
    edits: Array<{ entryId: string; patch: PersonalAssetEntryPatch }>
    removed: string[]
    now: Date
    receiptId: string
  }): Promise<SyncResult>
  pendingOutbox(scope: PersonalAssetScope): Promise<PersonalAssetHoldOutboxRecord[]>
  pendingOutboxByHolder(scope: PersonalAssetScope, holderId: string): Promise<PersonalAssetHoldOutboxRecord[]>
  isActiveHolder(scope: PersonalAssetScope, holderId: string, platformVersionId: string): Promise<boolean>
  claimOutboxLease(input: PersonalOutboxClaimInput): Promise<PersonalAssetHoldOutboxRecord | null>
  releaseOutboxLease(outboxId: string, owner: string, token?: string | null): Promise<void>
  markOutboxDone(outboxId: string, options?: PersonalOutboxResultOptions): Promise<boolean>
  markOutboxAttempt(outboxId: string, options?: PersonalOutboxAttemptOptions): Promise<boolean>
  disconnect(): Promise<void>
}

export async function connectPersonalAssetStore(assetsUrl: string): Promise<PersonalAssetStore> {
  const client = await connectGeneratedClient('business', assetsUrl)
  return storeOf(client)
}

function storeOf(client: ConnectedBusinessClient): PersonalAssetStore {
  const outbox = holdOutbox(
    client.assetHoldOutbox,
    (run) => client.$transaction((tx) => run(tx.assetHoldOutbox)),
    toOutboxRecord,
  )
  return {
    async snapshot(scope) {
      const [entries, state] = await Promise.all([readActiveEntries(client, scope), readState(client, scope)])
      const snapshot = snapshotDigest(entries)
      return { entries, state, receipt: receiptOfState(state, snapshot.digest, snapshot.entryCount) }
    },
    entry: (scope, entryId) => readEntry(client, scope, entryId),
    async activeReference(scope, entryId, target) {
      const row = await client.personalAssetReference.findFirst({
        where: { ...scopeWhere(scope), entryId, target, state: 'active' },
      })
      return row ? toReferenceRecord(row) : null
    },
    async referenceByTarget(scope, entryId, target) {
      const row = await client.personalAssetReference.findFirst({
        where: { ...scopeWhere(scope), entryId, target },
      })
      return row ? toReferenceRecord(row) : null
    },
    createEntries: (input) => createEntriesOp(client, input),
    createReference: (input) => createReferenceOp(client, input),
    reviveReference: (input) => reviveReferenceOp(client, input),
    releaseReference: (input) => releaseReferenceOp(client, input),
    deleteReference: (input) => deleteReferenceOp(client, input),
    releaseReferencesByTargets: (input) => releaseReferencesByTargetsOp(client, input),
    updateEntry: (input) => updateEntryOp(client, input),
    sync: (input) => applySyncOp(client, input),
    pendingOutbox: (scope) =>
      outbox.pending({
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        OR: personalOutboxPrefixes,
      }),
    async pendingOutboxByHolder(scope, holderId) {
      const rows = await client.assetHoldOutbox.findMany({
        where: {
          workspaceId: scope.workspaceId,
          ownerNamespace: scope.ownerNamespace,
          holderId,
          status: 'pending',
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toOutboxRecord)
    },
    async isActiveHolder(scope, holderId, platformVersionId) {
      const row = await client.personalAssetReference.findFirst({
        where: {
          ...scopeWhere(scope),
          holderId,
          state: 'active',
          assetVersionId: platformVersionId,
        },
        select: { id: true },
      })
      return row !== null
    },
    async claimOutboxLease(input) {
      const row = await outbox.claimOutboxLease(input.id, input.owner, input.now, input.expiresAt, {
        ignoreBackoff: input.ignoreBackoff ?? false,
        where: {
          workspaceId: input.scope.workspaceId,
          ownerNamespace: input.scope.ownerNamespace,
          OR: personalOutboxPrefixes,
        },
      })
      return row ?? null
    },
    releaseOutboxLease: (outboxId, owner, token) =>
      outbox.releaseOutboxLease(outboxId, owner, new Date(), token),
    markOutboxDone: (outboxId, options) =>
      outbox.markOutboxDone(outboxId, options?.now ?? new Date(), options),
    markOutboxAttempt: (outboxId, options) =>
      outbox.markOutboxAttempt(outboxId, options?.now ?? new Date(), options),
    disconnect: () => client.$disconnect(),
  }
}
