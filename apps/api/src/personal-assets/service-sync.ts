import { AccessError } from '../access-policy.js'
import type { PlatformAssetsClient, PlatformCaller } from '../platform-assets.client.js'
import { newReceiptId, type PersonalAssetOperations } from './common.js'
import { PersonalAssetError } from './errors.js'
import { requireId, type SyncEditsInput } from './policy.js'
import type { PersonalAssetStore } from './store.js'
import { drainPersonalOutbox } from './storage.js'
import type {
  PersonalAssetEntryPatch,
  PersonalAssetReceipt,
  PersonalAssetRecord,
  PersonalAssetScope,
} from './types.js'

export type OutboxOutcome = { drained: number; pending: number }

async function missingVersions(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  entries: readonly PersonalAssetRecord[],
  reportMissing: boolean,
): Promise<Record<string, boolean>> {
  const missing: Record<string, boolean> = {}
  if (!reportMissing) return missing
  for (const entry of entries) {
    const versionId = entry.assetVersionId
    if (!versionId) continue
    try {
      const version = await platform.getVersion(caller, versionId)
      if (version.status !== 'ready') missing[versionId] = true
    } catch (error) {
      if (error instanceof AccessError && error.code === 'ASSET_VERSION_UNAVAILABLE') {
        missing[versionId] = true
        continue
      }
      throw error
    }
  }
  return missing
}

export async function syncPersonalEntries(
  ops: PersonalAssetOperations,
  input: SyncEditsInput,
  now: Date,
): Promise<{
  entries: PersonalAssetRecord[]
  edited: string[]
  removed: string[]
  missing: Record<string, boolean>
  receipt: PersonalAssetReceipt
  outbox: OutboxOutcome | null
}> {
  const { platform, caller, store, scope } = ops
  const requestedEditIds = new Set(input.edits.map((edit) => edit.entryId))
  const result = await store.sync({
    scope,
    edits: input.edits,
    removed: input.removed,
    now,
    receiptId: newReceiptId(),
  })
  const outbox =
    result.removed.length > 0
      ? await drainPersonalOutbox(platform, caller, store, scope, {
          outboxIds: result.outboxIds,
          ignoreBackoff: true,
        })
      : null
  const missing = await missingVersions(platform, caller, result.entries, input.reportMissing)
  const unknownRequests = [...requestedEditIds].filter((entryId) => !result.edited.includes(entryId))
  for (const entryId of unknownRequests) missing[entryId] = true
  for (const entryId of result.missing) missing[entryId] = true
  return {
    entries: result.entries,
    edited: result.edited,
    removed: result.removed,
    missing,
    receipt: result.receipt,
    outbox,
  }
}

export async function deletePersonalEntry(
  ops: PersonalAssetOperations,
  entryId: string,
  now: Date,
): Promise<{
  removed: boolean
  receipt: PersonalAssetReceipt
  outbox: OutboxOutcome
}> {
  const { platform, caller, store, scope } = ops
  const id = requireId(entryId)
  const result = await store.sync({
    scope,
    edits: [],
    removed: [id],
    now,
    receiptId: newReceiptId(),
  })
  if (result.removed.length === 0) throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
  const outbox = await drainPersonalOutbox(platform, caller, store, scope, {
    outboxIds: result.outboxIds,
    ignoreBackoff: true,
  })
  return { removed: true, receipt: result.receipt, outbox }
}

export async function updatePersonalEntry(
  store: PersonalAssetStore,
  scope: PersonalAssetScope,
  entryId: string,
  patch: PersonalAssetEntryPatch,
  now: Date,
): Promise<{
  entry: PersonalAssetRecord
  receipt: PersonalAssetReceipt
}> {
  const id = requireId(entryId)
  const result = await store.updateEntry({
    scope,
    entryId: id,
    patch,
    now,
    receiptId: newReceiptId(),
  })
  if (!result) throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
  return { entry: result.entry, receipt: result.receipt }
}
