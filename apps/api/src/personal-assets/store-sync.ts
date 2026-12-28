import type { BusinessModels, BusinessTransaction } from '@optisensus/database'
import { snapshotDigest } from './canonical.js'
import { PersonalAssetError } from './errors.js'
import { lockPersonalScope } from './store-locks.js'
import { writeReceipt } from './store-receipt.js'
import { readActiveEntries, readState } from './store-snapshot.js'
import { receiptOfState, scopeWhere } from './store-records.js'
import { releaseEntryHolds } from './store-outbox.js'
import type {
  PersonalAssetEntryPatch,
  PersonalAssetReceipt,
  PersonalAssetRecord,
  PersonalAssetScope,
  PersonalAssetSyncStateRecord,
} from './types.js'

function patchData(patch: PersonalAssetEntryPatch): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  if (patch.title !== undefined) data.title = patch.title
  if (patch.content !== undefined) data.content = patch.content
  if (patch.tags !== undefined) data.tags = patch.tags
  if (patch.category !== undefined) data.category = patch.category
  if (patch.source !== undefined) data.source = patch.source
  if (patch.metadata !== undefined) data.metadata = patch.metadata
  return data
}

function assertContentAllowed(entry: PersonalAssetRecord, patch: PersonalAssetEntryPatch): void {
  if (
    (entry.kind !== 'text' && patch.content !== undefined) ||
    (entry.kind === 'model' && patch.metadata !== undefined)
  ) {
    throw new PersonalAssetError('PERSONAL_ASSET_INVALID_INPUT')
  }
}

async function applyPatch(
  tx: BusinessModels,
  scope: PersonalAssetScope,
  entry: PersonalAssetRecord,
  patch: PersonalAssetEntryPatch,
  now: Date,
): Promise<void> {
  assertContentAllowed(entry, patch)
  await tx.personalAsset.updateMany({
    where: { ...scopeWhere(scope), id: entry.id, status: 'active' },
    data: { ...patchData(patch), updatedAt: now },
  })
}

async function removeEntry(
  tx: BusinessModels,
  scope: PersonalAssetScope,
  entry: PersonalAssetRecord,
  now: Date,
): Promise<string[]> {
  const where = scopeWhere(scope)
  await tx.personalAsset.updateMany({
    where: { ...where, id: entry.id, status: 'active' },
    data: { status: 'deleted', deletedAt: now, updatedAt: now },
  })
  await tx.personalAssetReference.updateMany({
    where: { ...where, entryId: entry.id, state: 'active' },
    data: { state: 'released', updatedAt: now },
  })
  const released = await releaseEntryHolds(tx, scope, entry, now)
  return released.map((row) => row.id)
}

export type SyncResult = {
  entries: PersonalAssetRecord[]
  edited: string[]
  removed: string[]
  missing: string[]
  receipt: PersonalAssetReceipt
  state: PersonalAssetSyncStateRecord | null
  outboxIds: string[]
}

export async function applySyncOp(
  client: { $transaction<T>(fn: (tx: BusinessTransaction) => Promise<T>): Promise<T> },
  input: {
    scope: PersonalAssetScope
    edits: Array<{ entryId: string; patch: PersonalAssetEntryPatch }>
    removed: string[]
    now: Date
    receiptId: string
  },
): Promise<SyncResult> {
  return client.$transaction(async (tx) => {
    await lockPersonalScope(tx, input.scope)
    const before = await readActiveEntries(tx, input.scope)
    const byId = new Map(before.map((entry) => [entry.id, entry]))
    const edited: string[] = []
    const removed: string[] = []
    const missing: string[] = []
    const outboxIds: string[] = []
    for (const edit of input.edits) {
      const entry = byId.get(edit.entryId)
      if (!entry) {
        missing.push(edit.entryId)
        continue
      }
      await applyPatch(tx, input.scope, entry, edit.patch, input.now)
      edited.push(entry.id)
    }
    for (const entryId of input.removed) {
      const entry = byId.get(entryId)
      if (!entry || entry.status !== 'active') continue
      if (removed.includes(entryId)) continue
      outboxIds.push(...(await removeEntry(tx, input.scope, entry, input.now)))
      removed.push(entryId)
    }
    if (edited.length === 0 && removed.length === 0) {
      const state = await readState(tx, input.scope)
      const snapshot = snapshotDigest(before)
      return {
        entries: before,
        edited,
        removed,
        missing,
        receipt: receiptOfState(state, snapshot.digest, snapshot.entryCount),
        state,
        outboxIds,
      }
    }
    const entries = await readActiveEntries(tx, input.scope)
    const { receipt, state } = await writeReceipt(tx, input.scope, entries, input.now, input.receiptId)
    return { entries, edited, removed, missing, receipt, state, outboxIds }
  })
}

export type UpdateEntryResult = {
  entries: PersonalAssetRecord[]
  entry: PersonalAssetRecord
  receipt: PersonalAssetReceipt
  state: PersonalAssetSyncStateRecord
}

export async function updateEntryOp(
  client: { $transaction<T>(fn: (tx: BusinessTransaction) => Promise<T>): Promise<T> },
  input: {
    scope: PersonalAssetScope
    entryId: string
    patch: PersonalAssetEntryPatch
    now: Date
    receiptId: string
  },
): Promise<UpdateEntryResult | null> {
  return client.$transaction(async (tx) => {
    await lockPersonalScope(tx, input.scope)
    const before = await readActiveEntries(tx, input.scope)
    const entry = before.find((candidate) => candidate.id === input.entryId)
    if (!entry) return null
    await applyPatch(tx, input.scope, entry, input.patch, input.now)
    const entries = await readActiveEntries(tx, input.scope)
    const updated = entries.find((candidate) => candidate.id === input.entryId)
    if (!updated) throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
    const { receipt, state } = await writeReceipt(tx, input.scope, entries, input.now, input.receiptId)
    return { entries, entry: updated, receipt, state }
  })
}
