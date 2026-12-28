import { randomUUID } from 'node:crypto'
import type { AssetStore } from '../asset-store.js'
import {
  acquireReservedHold,
  compensateReservations,
  reservationFor,
  reserveCanvasHold,
} from '../canvas-hold-reservations.js'
import { newReceiptId, newReferenceId, referenceHolder, type PersonalAssetOperations } from './common.js'
import { PersonalAssetError } from './errors.js'
import { requireId, type CanvasReferenceTarget } from './policy.js'
import {
  acquirePersonalHold,
  drainPersonalOutbox,
  releasePersonalHold,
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

type ReferenceOperations = PersonalAssetOperations & { assetStore: AssetStore }
type Target = CanvasReferenceTarget & { entryId: string; canvasVersion: number }

async function writeReference(
  ops: ReferenceOperations,
  target: Target,
  identity: { referenceId: string; generation: number; assetVersionId: string | null },
  now: Date,
) {
  const { referenceId, generation, assetVersionId } = identity
  const holderId = referenceHolder(referenceId, generation)
  const reservation = assetVersionId
    ? reservationFor('personal-reference:' + randomUUID(), holderId, assetVersionId)
    : null
  try {
    if (reservation) {
      await reserveCanvasHold(ops, reservation)
      await acquireReservedHold(
        ops,
        reservation,
        () => acquirePersonalHold(ops.platform, ops.caller, reservation.platformVersionId, holderId),
        () => {
          throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
        },
      )
    }
    return await ops.store.createReference({
      scope: ops.scope,
      reference: { ...target, ...identity, holderId, reservation },
      now,
      receiptId: newReceiptId(),
    })
  } catch (error) {
    if (reservation) await compensateReservations(ops, [reservation]).catch(() => undefined)
    throw error
  }
}

export async function addPersonalReference(
  ops: ReferenceOperations,
  input: Target,
  now: Date,
): Promise<ReferenceOutcome> {
  const { store, scope } = ops
  const entryId = requireId(input.entryId)
  const entry = await store.entry(scope, entryId)
  if (!entry) throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
  const existing = await store.referenceByTarget(scope, entryId, input.target)
  if (existing?.state === 'active') {
    const snapshot = await store.snapshot(scope)
    return { reference: existing, receipt: snapshot.receipt, created: false, outbox: null }
  }
  const oldIds = existing ? await releasePreviousGeneration(ops, existing) : []
  const result = await writeReference(
    ops,
    { ...input, entryId },
    {
      referenceId: existing?.id ?? newReferenceId(),
      generation: (existing?.generation ?? 0) + 1,
      assetVersionId: entry.assetVersionId,
    },
    now,
  )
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
