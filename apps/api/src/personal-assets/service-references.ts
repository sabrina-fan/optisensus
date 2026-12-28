import { newReceiptId, newReferenceId, referenceHolder, type PersonalAssetOperations } from './common.js'
import { PersonalAssetError } from './errors.js'
import { requireId } from './policy.js'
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
  const generation = existing ? existing.generation + 1 : 1
  const holderId = referenceHolder(referenceId, generation)
  const assetVersionId = entry.file?.assetVersionId ?? null

  let oldPending: Awaited<ReturnType<typeof store.pendingOutboxByHolder>> = []
  if (existing) {
    oldPending = await store.pendingOutboxByHolder(scope, existing.holderId)
    const shouldRelease = new Map<string, { platformVersionId: string; holderId: string }>()
    for (const row of oldPending) {
      if (!row.platformVersionId || !row.holderId) continue
      shouldRelease.set(`${row.platformVersionId}\u0000${row.holderId}`, {
        platformVersionId: row.platformVersionId,
        holderId: row.holderId,
      })
    }
    if (existing.assetVersionId && existing.holderId) {
      shouldRelease.set(`${existing.assetVersionId}\u0000${existing.holderId}`, {
        platformVersionId: existing.assetVersionId,
        holderId: existing.holderId,
      })
    }
    for (const row of shouldRelease.values()) {
      await releasePersonalHold(platform, caller, row.platformVersionId, row.holderId)
    }
  }

  let acquired = false
  if (assetVersionId) {
    await acquirePersonalHold(platform, caller, assetVersionId, holderId)
    acquired = true
  }
  let result
  try {
    result = existing
      ? await store.reviveReference({
          scope,
          referenceId,
          entryId,
          target: input.target,
          assetVersionId,
          holderId,
          expectedGeneration: existing.generation,
          generation,
          now,
          receiptId: newReceiptId(),
        })
      : await store.createReference({
          scope,
          reference: {
            referenceId,
            entryId,
            target: input.target,
            assetVersionId,
            holderId,
            generation,
          },
          now,
          receiptId: newReceiptId(),
        })
  } catch (error) {
    if (assetVersionId && acquired) {
      await releasePersonalHoldQuietly(platform, caller, assetVersionId, holderId)
    }
    throw error
  }

  let outbox: Awaited<ReturnType<typeof settlePersonalOutboxes>> | null = null
  if (oldPending.length > 0) {
    try {
      outbox = await settlePersonalOutboxes(
        store,
        scope,
        oldPending.map((row) => row.id),
      )
    } catch {
      // 引用已提交，旧 outbox 仅可尽力结算；失败时交给共享 Worker 对账。
      outbox = { drained: 0, pending: new Set(oldPending.map((row) => row.id)).size }
    }
  }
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
