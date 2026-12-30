import type { BusinessModels, BusinessTransaction } from '@optisensus/database'
import { withHoldLease, writeHoldInTransaction } from '../hold-outbox.js'
import { PersonalAssetError, isUniqueViolation } from './errors.js'
import { writeReceipt } from './store-receipt.js'
import { lockPersonalScope } from './store-locks.js'
import { readActiveEntries } from './store-snapshot.js'
import { scopeWhere, toReferenceRecord } from './store-records.js'
import { insertReleaseOutbox } from './store-outbox.js'
import type {
  PersonalAssetEntryWrite,
  PersonalAssetReceipt,
  PersonalAssetRecord,
  PersonalAssetReferenceInput,
  PersonalAssetReferenceRecord,
  PersonalAssetScope,
  PersonalAssetSyncStateRecord,
} from './types.js'

export type CreateEntriesResult = {
  entries: PersonalAssetRecord[]
  created: PersonalAssetRecord[]
  receipt: PersonalAssetReceipt
  state: PersonalAssetSyncStateRecord
}

function versionRowsOf(scope: PersonalAssetScope, entries: readonly PersonalAssetEntryWrite[], now: Date) {
  const rows = new Map<string, Record<string, unknown>>()
  for (const entry of entries) {
    if (!entry.file) continue
    rows.set(entry.file.versionRecordId, {
      id: entry.file.versionRecordId,
      ...scopeWhere(scope),
      assetVersionId: entry.file.assetVersionId,
      platformUploadId: entry.file.platformUploadId,
      sha256: entry.file.sha256,
      byteSize: BigInt(entry.file.byteSize),
      contentType: entry.file.contentType,
      fileName: entry.file.fileName,
      width: entry.file.width,
      height: entry.file.height,
      durationMs: entry.file.durationMs,
      createdAt: now,
      updatedAt: now,
    })
  }
  return [...rows.values()]
}

async function insertEntries(
  client: BusinessModels,
  scope: PersonalAssetScope,
  entries: readonly PersonalAssetEntryWrite[],
  now: Date,
): Promise<void> {
  for (const entry of entries) {
    await client.personalAsset.create({
      data: {
        id: entry.entryId,
        ...scopeWhere(scope),
        kind: entry.kind,
        title: entry.title,
        content: entry.content,
        assetVersionId: entry.file?.assetVersionId ?? null,
        tags: entry.tags,
        category: entry.category,
        source: entry.source,
        metadata: entry.metadata,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    })
  }
}

export async function createEntriesOp(
  client: { $transaction<T>(fn: (tx: BusinessTransaction) => Promise<T>): Promise<T> },
  input: {
    scope: PersonalAssetScope
    beforeCreate?: (tx: BusinessTransaction) => Promise<void>
    entries: PersonalAssetEntryWrite[]
    now: Date
    receiptId: string
  },
): Promise<CreateEntriesResult> {
  try {
    return await client.$transaction(async (tx) => {
      await input.beforeCreate?.(tx)
      await lockPersonalScope(tx, input.scope)
      const versions = versionRowsOf(input.scope, input.entries, input.now)
      for (const row of versions) {
        const existing = await tx.personalAssetVersion.findFirst({
          where: {
            workspaceId: input.scope.workspaceId,
            ownerNamespace: input.scope.ownerNamespace,
            workbench: input.scope.workbench,
            userId: input.scope.userId,
            assetVersionId: row.assetVersionId,
          },
        })
        if (!existing) await tx.personalAssetVersion.create({ data: row })
      }
      await insertEntries(tx, input.scope, input.entries, input.now)
      const entries = await readActiveEntries(tx, input.scope)
      const { receipt, state } = await writeReceipt(tx, input.scope, entries, input.now, input.receiptId)
      const wanted = new Set(input.entries.map((entry) => entry.entryId))
      const created = entries.filter((entry) => wanted.has(entry.id))
      return { entries, created, receipt, state }
    })
  } catch (error) {
    if (isUniqueViolation(error)) throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
    throw error
  }
}

export type ReferenceMutationResult = {
  entries: PersonalAssetRecord[]
  reference: PersonalAssetReferenceRecord
  receipt: PersonalAssetReceipt
  state: PersonalAssetSyncStateRecord
  outboxIds: string[]
}

async function lockReferenceTarget(
  tx: BusinessTransaction,
  scope: PersonalAssetScope,
  reference: PersonalAssetReferenceInput,
) {
  // 与画布保存同序，先锁定预检过的画布版本，再锁定个人素材。平台请求始终在事务外。
  const [target] = await tx.$queryRaw<{ column1: boolean }[]>`
    VALUES (business.lock_ic_reference_target(
      ${scope.workspaceId}, ${scope.ownerNamespace}, ${reference.canvasId},
      ${reference.canvasVersion}::integer, ${reference.nodeId}
    ))
  `
  if (target?.column1 !== true) throw new PersonalAssetError('PERSONAL_ASSET_INVALID_INPUT')
  await lockPersonalScope(tx, scope)
  const entry = await tx.personalAsset.findFirst({
    where: { ...scopeWhere(scope), id: reference.entryId, status: 'active' },
    select: { assetVersionId: true },
  })
  if (!entry) throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
  if (entry.assetVersionId !== reference.assetVersionId)
    throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
}

async function settleReferenceHold(
  tx: BusinessTransaction,
  scope: PersonalAssetScope,
  { reservation, assetVersionId, holderId }: PersonalAssetReferenceInput,
) {
  if (assetVersionId === null && reservation === null) return
  if (!assetVersionId || !reservation) throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
  const key = {
    id: reservation.outboxId,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    platformVersionId: assetVersionId,
    operation: 'release',
    holderId,
  }
  const done = await withHoldLease(
    () => writeHoldInTransaction(tx.assetHoldOutbox, key, reservation, { kind: 'done', now: new Date() }),
    false,
  )
  if (!done) throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
}

async function registerReference(
  tx: BusinessTransaction,
  scope: PersonalAssetScope,
  reference: PersonalAssetReferenceInput,
  now: Date,
) {
  const { referenceId: id, entryId, target, assetVersionId, holderId, generation } = reference
  const key = { ...scopeWhere(scope), id, entryId, target }
  const data = { assetVersionId, holderId, state: 'active', generation, updatedAt: now }
  if (generation === 1) {
    return tx.personalAssetReference.create({ data: { ...key, ...data, createdAt: now } })
  }
  const revived = await tx.personalAssetReference.updateMany({
    where: { ...key, state: 'released', generation: generation - 1 },
    data,
  })
  if (revived.count !== 1) throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
  const row = await tx.personalAssetReference.findFirst({ where: key })
  if (!row) throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
  return row
}

export async function createReferenceOp(
  client: { $transaction<T>(fn: (tx: BusinessTransaction) => Promise<T>): Promise<T> },
  input: {
    scope: PersonalAssetScope
    reference: PersonalAssetReferenceInput
    now: Date
    receiptId: string
  },
): Promise<ReferenceMutationResult> {
  const { scope, reference, now, receiptId } = input
  try {
    return await client.$transaction(async (tx) => {
      await lockReferenceTarget(tx, scope, reference)
      await settleReferenceHold(tx, scope, reference)
      const row = await registerReference(tx, scope, reference, now)
      const entries = await readActiveEntries(tx, scope)
      const { receipt, state } = await writeReceipt(tx, scope, entries, now, receiptId)
      return { entries, reference: toReferenceRecord(row), receipt, state, outboxIds: [] }
    })
  } catch (error) {
    if (isUniqueViolation(error)) throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
    throw error
  }
}

export async function releaseReferenceOp(
  client: { $transaction<T>(fn: (tx: BusinessTransaction) => Promise<T>): Promise<T> },
  input: {
    scope: PersonalAssetScope
    entryId: string
    referenceId: string
    now: Date
    receiptId: string
  },
): Promise<ReferenceMutationResult | null> {
  return client.$transaction(async (tx) => {
    await lockPersonalScope(tx, input.scope)
    const where = scopeWhere(input.scope)
    const row = await tx.personalAssetReference.findFirst({
      where: { ...where, id: input.referenceId, entryId: input.entryId, state: 'active' },
    })
    if (!row) return null
    await tx.personalAssetReference.updateMany({
      where: { ...where, id: input.referenceId, entryId: input.entryId, state: 'active' },
      data: { state: 'released', updatedAt: input.now },
    })
    const versionId = typeof row.assetVersionId === 'string' ? row.assetVersionId : null
    const holderId = typeof row.holderId === 'string' ? row.holderId : ''
    const outboxIds: string[] = []
    if (versionId && holderId) {
      const outbox = await insertReleaseOutbox(tx, input.scope, versionId, holderId, input.now)
      outboxIds.push(outbox.id)
    }
    const entries = await readActiveEntries(tx, input.scope)
    const { receipt, state } = await writeReceipt(tx, input.scope, entries, input.now, input.receiptId)
    const updated = await tx.personalAssetReference.findFirst({
      where: { ...where, id: input.referenceId, entryId: input.entryId },
    })
    return {
      entries,
      reference: toReferenceRecord(updated ?? row),
      receipt,
      state,
      outboxIds,
    }
  })
}
