import { newReceiptId, newReferenceId, referenceHolder, type PersonalAssetOperations } from './common.js'
import { PersonalAssetError } from './errors.js'
import { requireId } from './policy.js'
import { acquirePersonalHold, drainPersonalOutbox, releasePersonalHoldQuietly } from './storage.js'
import type { PersonalAssetReceipt, PersonalAssetReferenceRecord } from './types.js'

export type ReferenceOutcome = {
  reference: PersonalAssetReferenceRecord
  receipt: PersonalAssetReceipt
  created: boolean
  outbox: { drained: number; pending: number } | null
}

export async function addPersonalReference(
  ops: PersonalAssetOperations,
  input: { entryId: string; target: string },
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
  const referenceId = existing?.id ?? newReferenceId()
  const holderId = existing?.holderId ?? referenceHolder(referenceId)
  const assetVersionId = entry.file?.assetVersionId ?? null
  if (assetVersionId) {
    await acquirePersonalHold(platform, caller, assetVersionId, holderId)
  }
  try {
    const result = existing
      ? await store.reviveReference({
          scope,
          referenceId,
          entryId,
          target: input.target,
          assetVersionId,
          holderId,
          now,
          receiptId: newReceiptId(),
        })
      : await store.createReference({
          scope,
          reference: { referenceId, entryId, target: input.target, assetVersionId, holderId },
          now,
          receiptId: newReceiptId(),
        })
    return { reference: result.reference, receipt: result.receipt, created: true, outbox: null }
  } catch (error) {
    if (assetVersionId) {
      await releasePersonalHoldQuietly(platform, caller, assetVersionId, holderId)
    }
    throw error
  }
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
  const outbox = await drainPersonalOutbox(platform, caller, store, scope)
  return { reference: result.reference, receipt: result.receipt, created: false, outbox }
}
