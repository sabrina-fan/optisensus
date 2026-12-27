import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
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
import { pendingOutboxRows, readActiveEntries, readEntry, readState } from './store-snapshot.js'
import { scopeWhere, toReferenceRecord, receiptOfState } from './store-records.js'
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
  markOutboxDone(outboxId: string): Promise<void>
  markOutboxAttempt(outboxId: string): Promise<void>
  disconnect(): Promise<void>
}

export async function connectPersonalAssetStore(assetsUrl: string): Promise<PersonalAssetStore> {
  const client = await connectGeneratedClient('business', assetsUrl)
  return storeOf(client)
}

function storeOf(client: ConnectedBusinessClient): PersonalAssetStore {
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
    pendingOutbox: (scope) => pendingOutboxRows(client, scope),
    async markOutboxDone(outboxId) {
      const now = new Date()
      await client.assetHoldOutbox.updateMany({
        where: { id: outboxId, status: 'pending' },
        data: { status: 'done', completedAt: now, updatedAt: now },
      })
    },
    async markOutboxAttempt(outboxId) {
      await client.assetHoldOutbox.updateMany({
        where: { id: outboxId, status: 'pending' },
        data: { attempts: { increment: 1 }, updatedAt: new Date() },
      })
    },
    disconnect: () => client.$disconnect(),
  }
}
