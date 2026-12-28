import { newReceiptId, newReferenceId, referenceHolder, type PersonalAssetOperations } from './common.js'
import { PersonalAssetError } from './errors.js'
import { requireId, type CanvasReferenceTarget } from './policy.js'
import {
  acquirePersonalHold,
  drainPersonalOutbox,
  releasePersonalHold,
  releasePersonalHoldQuietly,
  settlePersonalOutboxes,
} from './storage.js'
import type { PersonalAssetReceipt, PersonalAssetReferenceRecord } from './types.js'

export type ReferenceOutcome = {
  reference: PersonalAssetReferenceRecord
  receipt: PersonalAssetReceipt
  created: boolean
  outbox: { drained: number; pending: number } | null
}

async function releasePreviousGeneration(
  { store, scope, platform, caller }: PersonalAssetOperations,
  existing: PersonalAssetReferenceRecord,
) {
  const pending = await store.pendingOutboxByHolder(scope, existing.holderId)
  const versions = new Set(pending.map((row) => row.platformVersionId))
  if (existing.assetVersionId) versions.add(existing.assetVersionId)
  for (const version of versions) {
    await releasePersonalHold(platform, caller, version, existing.holderId)
  }
  return pending.map((row) => row.id)
}

export async function addPersonalReference(
  ops: PersonalAssetOperations,
  input: CanvasReferenceTarget & { entryId: string; canvasVersion: number },
  now: Date,
): Promise<ReferenceOutcome> {
  const { platform, caller, store, scope } = ops
  const entryId = requireId(input.entryId)
  const entry = await store.entry(scope, entryId)
  if (!entry) throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
  const existing = await store.referenceByTarget(scope, entryId, input.target)
  if (existing?.state === 'active') {
    const snapshot = await store.snapshot(scope)
    return { reference: existing, receipt: snapshot.receipt, created: false, outbox: null }
  }
  const oldIds = existing ? await releasePreviousGeneration(ops, existing) : []
  const referenceId = existing?.id ?? newReferenceId()
  const generation = (existing?.generation ?? 0) + 1
  const holderId = referenceHolder(referenceId, generation)
  const { assetVersionId } = entry
  if (assetVersionId) await acquirePersonalHold(platform, caller, assetVersionId, holderId)
  let result
  try {
    result = await store.createReference({
      scope,
      reference: { ...input, entryId, referenceId, assetVersionId, holderId, generation },
      now,
      receiptId: newReceiptId(),
    })
  } catch (error) {
    if (assetVersionId) await releasePersonalHoldQuietly(platform, caller, assetVersionId, holderId)
    throw error
  }
  const outbox = oldIds.length
    ? await settlePersonalOutboxes(store, scope, oldIds).catch(() => ({ drained: 0, pending: oldIds.length }))
    : null
  return { reference: result.reference, receipt: result.receipt, created: true, outbox }
}

export async function removePersonalReference(
  ops: PersonalAssetOperations,
  input: { entryId: string; referenceId: string },
  now: Date,
): Promise<ReferenceOutcome> {
  const { platform, caller, store, scope } = ops
  const entryId = requireId(input.entryId)
  const referenceId = requireId(input.referenceId)
  const result = await store.releaseReference({
    scope,
    entryId,
    referenceId,
    now,
    receiptId: newReceiptId(),
  })
  if (!result) throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
  const outbox =
    result.outboxIds.length > 0
      ? await drainPersonalOutbox(platform, caller, store, scope, {
          outboxIds: result.outboxIds,
          ignoreBackoff: true,
        })
      : { drained: 0, pending: 0 }
  return { reference: result.reference, receipt: result.receipt, created: false, outbox }
}
