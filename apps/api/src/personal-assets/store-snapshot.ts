import type { BusinessModels } from '@optisensus/database'
import type {
  PersonalAssetFileRecord,
  PersonalAssetHoldOutboxRecord,
  PersonalAssetRecord,
  PersonalAssetReferenceRecord,
  PersonalAssetScope,
  PersonalAssetSyncStateRecord,
} from './types.js'
import {
  scopeWhere,
  toEntryRecord,
  toFileRecord,
  toOutboxRecord,
  toReferenceRecord,
  toStateRecord,
} from './store-records.js'

function groupReferences(rows: Record<string, unknown>[]): Map<string, PersonalAssetReferenceRecord[]> {
  const grouped = new Map<string, PersonalAssetReferenceRecord[]>()
  for (const row of rows) {
    const reference = toReferenceRecord(row)
    const existing = grouped.get(reference.entryId) ?? []
    existing.push(reference)
    grouped.set(reference.entryId, existing)
  }
  for (const refs of grouped.values()) refs.sort((left, right) => left.id.localeCompare(right.id))
  return grouped
}

function assembleEntries(
  entryRows: Record<string, unknown>[],
  versionRows: Record<string, unknown>[],
  referenceRows: Record<string, unknown>[],
): PersonalAssetRecord[] {
  const files = new Map<string, PersonalAssetFileRecord>()
  for (const row of versionRows) {
    const file = toFileRecord(row)
    files.set(`${String(row.workspaceId)}:${file.assetVersionId}`, file)
  }
  const refsByEntry = groupReferences(referenceRows)
  return entryRows
    .map((row) => {
      const assetVersionId = typeof row.assetVersionId === 'string' ? row.assetVersionId : null
      const file = assetVersionId ? (files.get(`${String(row.workspaceId)}:${assetVersionId}`) ?? null) : null
      return toEntryRecord(row, file, refsByEntry.get(String(row.id)) ?? [])
    })
    .sort((left, right) => {
      const byCreated = left.createdAt.localeCompare(right.createdAt)
      return byCreated !== 0 ? byCreated : left.id.localeCompare(right.id)
    })
}

export async function readActiveEntries(
  client: BusinessModels,
  scope: PersonalAssetScope,
): Promise<PersonalAssetRecord[]> {
  const where = scopeWhere(scope)
  const entryRows = await client.personalAsset.findMany({
    where: { ...where, status: 'active' },
  })
  const versionRows = await client.personalAssetVersion.findMany({ where })
  const referenceRows = await client.personalAssetReference.findMany({
    where: { ...where, state: 'active' },
  })
  return assembleEntries(entryRows, versionRows, referenceRows)
}

export async function readEntry(
  client: BusinessModels,
  scope: PersonalAssetScope,
  entryId: string,
): Promise<PersonalAssetRecord | null> {
  const where = scopeWhere(scope)
  const row = await client.personalAsset.findFirst({
    where: { ...where, id: entryId, status: 'active' },
  })
  if (!row) return null
  const versionRows = await client.personalAssetVersion.findMany({
    where: { ...where, assetVersionId: typeof row.assetVersionId === 'string' ? row.assetVersionId : '' },
  })
  const referenceRows = await client.personalAssetReference.findMany({
    where: { ...where, entryId, state: 'active' },
  })
  return assembleEntries([row], versionRows, referenceRows)[0] ?? null
}

export async function readState(
  client: BusinessModels,
  scope: PersonalAssetScope,
): Promise<PersonalAssetSyncStateRecord | null> {
  const row = await client.personalAssetSyncState.findFirst({ where: scopeWhere(scope) })
  return row ? toStateRecord(row) : null
}

export async function pendingOutboxRows(
  client: BusinessModels,
  scope: PersonalAssetScope,
): Promise<PersonalAssetHoldOutboxRecord[]> {
  const rows = await client.assetHoldOutbox.findMany({
    where: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      status: 'pending',
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toOutboxRecord)
}
