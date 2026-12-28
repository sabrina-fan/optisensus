import { randomUUID } from 'node:crypto'
import type { BusinessModels, BusinessTransaction } from '@optisensus/database'
import { entryHolder, entryPrefix } from './holders.js'
import { scopeWhere } from './store-records.js'
import type { PersonalAssetHoldOutboxRecord, PersonalAssetRecord, PersonalAssetScope } from './types.js'

export async function insertReleaseOutbox(
  client: BusinessModels,
  scope: Pick<PersonalAssetScope, 'workspaceId' | 'ownerNamespace'>,
  platformVersionId: string,
  holderId: string,
  now: Date,
): Promise<PersonalAssetHoldOutboxRecord> {
  const id = `obx_${randomUUID()}`
  await client.assetHoldOutbox.create({
    data: {
      id,
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      platformVersionId,
      holderId,
      operation: 'release',
      status: 'pending',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    },
  })
  return {
    id,
    platformVersionId,
    holderId,
    leaseOwner: null,
    leaseToken: null,
  }
}

export async function releaseEntryHolds(
  client: BusinessModels,
  scope: PersonalAssetScope,
  entry: PersonalAssetRecord,
  now: Date,
): Promise<PersonalAssetHoldOutboxRecord[]> {
  const rows: PersonalAssetHoldOutboxRecord[] = []
  if (entry.assetVersionId) {
    rows.push(await insertReleaseOutbox(client, scope, entry.assetVersionId, entryHolder(entry.id), now))
  }
  for (const reference of entry.references) {
    if (reference.assetVersionId) {
      rows.push(await insertReleaseOutbox(client, scope, reference.assetVersionId, reference.holderId, now))
    }
  }
  return rows
}

// 只交给用户本人处理可证明归属的释放记录。被替换的旧代际和未绑定的临时持有交给 Worker。
export async function ownedReleases(
  client: BusinessModels,
  scope: PersonalAssetScope,
  rows: PersonalAssetHoldOutboxRecord[],
) {
  if (!rows.length) return []
  const where = scopeWhere(scope)
  const entryIds = rows
    .filter((row) => row.holderId.startsWith(entryPrefix))
    .map((row) => row.holderId.slice(entryPrefix.length))
  const holders = rows.map((row) => row.holderId)
  const [entries, references] = await Promise.all([
    client.personalAsset.findMany({ where: { ...where, id: { in: entryIds } }, select: { id: true } }),
    client.personalAssetReference.findMany({
      where: { ...where, holderId: { in: holders } },
      select: { holderId: true },
    }),
  ])
  const owned = new Set([
    ...entries.map((entry) => entryHolder(String(entry.id))),
    ...references.map((ref) => String(ref.holderId)),
  ])
  return rows.filter((row) => owned.has(row.holderId))
}

type HoldScope = { workspaceId: string; ownerNamespace: string; workbench: string }

export async function activePersonalHold(
  tx: BusinessTransaction,
  { workspaceId, ownerNamespace, workbench }: HoldScope,
  holderId: string,
  platformVersionId: string,
): Promise<boolean> {
  if (holderId.startsWith(entryPrefix)) {
    const entry = await tx.personalAsset.findFirst({
      where: {
        workspaceId,
        ownerNamespace,
        workbench,
        id: holderId.slice(entryPrefix.length),
        assetVersionId: platformVersionId,
        status: 'active',
      },
      select: { id: true },
    })
    return entry !== null
  }
  const [personal] = await tx.$queryRaw<{ column1: boolean }[]>`
    VALUES (business.ic_personal_holder_active(
      ${workspaceId}, ${ownerNamespace}, ${workbench}, ${holderId}, ${platformVersionId}
    ))
  `
  if (typeof personal?.column1 !== 'boolean') throw new Error('无法核对个人素材持有状态')
  return personal.column1
}
