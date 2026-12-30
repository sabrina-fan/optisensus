import { randomUUID } from 'node:crypto'
import {
  adminSqlSelect,
  connectGeneratedClient,
  type BusinessTransaction,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import { ProjectHistoryError } from './project-history/errors.ts'
import {
  checkedScope,
  dateOfInput,
  scopeWhere,
  purgeCandidates,
  purgeClaim,
} from './project-history-store-filters.ts'
import {
  historyAccessGrantOf,
  historyCreateData,
  historyGrantCreateData,
  historyRecordOf,
  historyReferenceCreateData,
  historyReferenceOf,
} from './project-history/records.ts'
import type { ProjectHistoryArchiveStoreInput, ProjectHistoryStore } from './project-history-store-types.ts'
import type {
  ProjectHistoryAccessGrantRecord,
  ProjectHistoryRecord,
  ProjectHistoryReferenceRecord,
  ProjectHistoryScope,
} from './project-history/types.ts'

export type { ProjectHistoryStore } from './project-history-store-types.ts'

async function archiveHistory(
  client: ConnectedBusinessClient,
  input: ProjectHistoryArchiveStoreInput,
): Promise<{ record: ProjectHistoryRecord; created: boolean }> {
  const scope = checkedScope(input.scope)
  const existing = await client.projectHistoryVersion.findFirst({
    where: { ...scopeWhere(scope), sourceEditId: input.sourceEditId, renderId: input.renderId },
  })
  if (existing) return { record: historyRecordOf(existing), created: false }
  const createdRow = await client.$transaction(async (tx) => {
    const latest = await tx.projectHistoryVersion.findFirst({
      where: scopeWhere(scope),
      orderBy: { versionNo: 'desc' },
    })
    const versionNo = (latest ? (latest as { versionNo: number }).versionNo : 0) + 1
    const data = historyCreateData({
      id: `phv_${randomUUID()}`,
      ...input,
      scope,
      versionNo,
      createdAt: dateOfInput(input.createdAt),
    })
    const created = await tx.projectHistoryVersion.create({ data })
    if (input.subtitleSrt) {
      const [saved] = await tx.$queryRaw<
        { column1: boolean }[]
      >`VALUES (business.archive_history_subtitle(${created.id},${input.subtitleSrt}))`
      if (!saved?.column1) throw new Error('历史字幕归档失败')
    }
    return created
  })
  return { record: historyRecordOf(createdRow), created: true }
}

// 在同一事务内锁住仍有效的版本，防止回收与创建引用或签发链接交错。
async function lockActiveVersion(
  tx: BusinessTransaction,
  scope: ProjectHistoryScope,
  id: string,
  version: string,
) {
  const updatedAt = dateOfInput(version)
  const locked = await tx.projectHistoryVersion.updateMany({
    where: { ...scopeWhere(scope), id, updatedAt, deletedAt: null, purgedAt: null },
    data: { updatedAt },
  })
  return locked.count === 1
}

async function createReference(
  client: ConnectedBusinessClient,
  input: Parameters<ProjectHistoryStore['createReference']>[0],
): Promise<{ record: ProjectHistoryReferenceRecord; created: boolean }> {
  const scope = checkedScope(input.scope)
  return client.$transaction(async (tx) => {
    if (!(await lockActiveVersion(tx, scope, input.historyId, input.expectedUpdatedAt))) {
      throw new ProjectHistoryError(
        'HISTORY_DELETED_REFERENCE_FORBIDDEN',
        '该成片已从历史列表删除，请恢复后再使用，或选择其他参考片',
      )
    }
    const existing = await tx.projectHistoryReference.findFirst({
      where: { ...scopeWhere(scope), historyId: input.historyId, holderId: input.holderId, state: 'active' },
    })
    if (existing) return { record: historyReferenceOf(existing), created: false }
    const row = await tx.projectHistoryReference.create({
      data: historyReferenceCreateData({
        id: `phr_${randomUUID()}`,
        scope,
        historyId: input.historyId,
        holderId: input.holderId,
        createdByUserId: input.createdByUserId,
        createdAt: dateOfInput(input.createdAt),
      }),
    })
    return { record: historyReferenceOf(row), created: true }
  })
}

async function releaseReference(
  client: ConnectedBusinessClient,
  input: Parameters<ProjectHistoryStore['releaseReference']>[0],
): Promise<ProjectHistoryReferenceRecord | null> {
  const scope = checkedScope(input.scope)
  const existing = await client.projectHistoryReference.findFirst({
    where: { ...scopeWhere(scope), historyId: input.historyId, id: input.referenceId },
  })
  if (!existing) return null
  if ((existing as { state: string }).state === 'released') return historyReferenceOf(existing)
  const updated = await client.$transaction(async (tx) => {
    await tx.projectHistoryReference.updateMany({
      where: { ...scopeWhere(scope), id: input.referenceId, state: 'active' },
      data: {
        state: 'released',
        releasedByUserId: input.releasedByUserId,
        releasedAt: dateOfInput(input.releasedAt),
      },
    })
    return tx.projectHistoryReference.findFirst({
      where: { ...scopeWhere(scope), id: input.referenceId },
    })
  })
  return updated ? historyReferenceOf(updated) : null
}

async function recycleHistory(
  client: ConnectedBusinessClient,
  input: Parameters<ProjectHistoryStore['recycleHistory']>[0],
): Promise<ProjectHistoryRecord | null> {
  const scope = checkedScope(input.scope)
  const updated = await client.$transaction(async (tx) => {
    const at = dateOfInput(input.deletedAt)
    const row = await tx.projectHistoryVersion.findFirst({
      where: { ...scopeWhere(scope), id: input.historyId },
    })
    if (!row) return null
    const existing = historyRecordOf(row)
    if (existing.deletedAt !== null) return row
    await tx.projectHistoryVersion.updateMany({
      where: { ...scopeWhere(scope), id: input.historyId, deletedAt: null },
      data: {
        deletedAt: at,
        deletedByUserId: input.deletedByUserId,
        expiresAt: dateOfInput(input.expiresAt),
        updatedAt: at,
      },
    })
    await tx.projectHistoryAccessGrant.updateMany({
      where: { ...scopeWhere(scope), historyId: input.historyId, revokedAt: null },
      data: {
        revokedAt: at,
        revokedByUserId: input.deletedByUserId,
        revokeReason: '移入回收区',
      },
    })
    return tx.projectHistoryVersion.findFirst({
      where: { ...scopeWhere(scope), id: input.historyId },
    })
  })
  return updated ? historyRecordOf(updated) : null
}

async function restoreHistory(
  client: ConnectedBusinessClient,
  input: Parameters<ProjectHistoryStore['restoreHistory']>[0],
): Promise<{ record: ProjectHistoryRecord | null; changed: boolean }> {
  const scope = checkedScope(input.scope)
  const at = dateOfInput(input.restoredAt)
  const row = await client.projectHistoryVersion.updateMany({
    where: {
      ...scopeWhere(scope),
      id: input.historyId,
      deletedAt: { not: null },
      expiresAt: { gt: at },
      updatedAt: dateOfInput(input.expectedUpdatedAt),
      purgedByUserId: null,
      purgedAt: null,
    },
    data: {
      deletedAt: null,
      deletedByUserId: null,
      expiresAt: null,
      restoredAt: at,
      restoredByUserId: input.restoredByUserId,
      updatedAt: at,
    },
  })
  if (row.count !== 1) {
    const existing = await client.projectHistoryVersion.findFirst({
      where: { ...scopeWhere(scope), id: input.historyId },
    })
    return { record: existing ? historyRecordOf(existing) : null, changed: false }
  }
  const updated = await client.projectHistoryVersion.findFirst({
    where: { ...scopeWhere(scope), id: input.historyId },
  })
  return { record: updated ? historyRecordOf(updated) : null, changed: true }
}

async function purgeExpired(
  client: ConnectedBusinessClient,
  input: Parameters<ProjectHistoryStore['purgeExpired']>[0],
) {
  const { record, purgedByUserId } = input
  const { where, data, owned } = purgeClaim(input)
  const claim = await client.projectHistoryVersion.updateMany({ where, data })
  if (!claim.count) return 'changed' as const

  // 只重试相同输出版本的 animation 持有。迟到的应答不能撤销或完成后续领取。
  try {
    await input.release()
  } catch {
    await client.projectHistoryVersion.updateMany({
      where: owned,
      data: { purgedByUserId: null, updatedAt: data.updatedAt },
    })
    return 'failed' as const
  }
  return client.$transaction(async (tx) => {
    const at = new Date(Math.max(Date.now(), data.updatedAt.getTime()))
    const saved = await tx.projectHistoryVersion.updateMany({
      where: owned,
      data: { purgedAt: at, updatedAt: at },
    })
    if (!saved.count) return 'changed' as const
    await tx.projectHistoryAccessGrant.updateMany({
      where: { ...scopeWhere(input.scope), historyId: record.id, revokedAt: null },
      data: { revokedAt: at, revokedByUserId: purgedByUserId, revokeReason: '到期清理' },
    })
    return 'purged' as const
  })
}

async function findHistoryRow(
  client: ConnectedBusinessClient,
  scope: ProjectHistoryScope,
  id: string,
): Promise<ProjectHistoryRecord | null> {
  const row = await client.projectHistoryVersion.findFirst({ where: { ...scopeWhere(scope), id } })
  return row ? historyRecordOf(row) : null
}

async function findHistoryBySourceRow(
  client: ConnectedBusinessClient,
  scope: ProjectHistoryScope,
  sourceEditId: string,
  renderId: string,
): Promise<ProjectHistoryRecord | null> {
  const row = await client.projectHistoryVersion.findFirst({
    where: { ...scopeWhere(scope), sourceEditId, renderId },
  })
  return row ? historyRecordOf(row) : null
}

async function listHistoryRows(
  client: ConnectedBusinessClient,
  scope: ProjectHistoryScope,
  filter: { deleted: boolean },
): Promise<ProjectHistoryRecord[]> {
  const rows = await client.projectHistoryVersion.findMany({
    where: { ...scopeWhere(scope), deletedAt: filter.deleted ? { not: null } : null },
    orderBy: [{ versionNo: 'desc' }, { id: 'desc' }],
  })
  return rows.map(historyRecordOf)
}

async function listReferenceRows(
  client: ConnectedBusinessClient,
  scope: ProjectHistoryScope,
  historyId: string,
): Promise<ProjectHistoryReferenceRecord[]> {
  const rows = await client.projectHistoryReference.findMany({
    where: { ...scopeWhere(scope), historyId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(historyReferenceOf)
}

async function activeReferenceCounts(
  client: ConnectedBusinessClient,
  scope: ProjectHistoryScope,
): Promise<Map<string, number>> {
  const rows = await client.projectHistoryReference.findMany({
    where: { ...scopeWhere(scope), state: 'active' },
  })
  const counts = new Map<string, number>()
  for (const row of rows) {
    const historyId = (row as { historyId?: unknown }).historyId
    if (typeof historyId !== 'string') continue
    counts.set(historyId, (counts.get(historyId) ?? 0) + 1)
  }
  return counts
}

async function findReferenceRow(
  client: ConnectedBusinessClient,
  scope: ProjectHistoryScope,
  historyId: string,
  referenceId: string,
): Promise<ProjectHistoryReferenceRecord | null> {
  const row = await client.projectHistoryReference.findFirst({
    where: { ...scopeWhere(scope), historyId, id: referenceId },
  })
  return row ? historyReferenceOf(row) : null
}

async function createGrantRow(
  client: ConnectedBusinessClient,
  input: Parameters<ProjectHistoryStore['createAccessGrant']>[0],
): Promise<ProjectHistoryAccessGrantRecord> {
  const scope = checkedScope(input.scope)
  return client.$transaction(async (tx) => {
    if (!(await lockActiveVersion(tx, scope, input.historyId, input.expectedUpdatedAt))) {
      throw new ProjectHistoryError('HISTORY_ACCESS_RECYCLED', '该成片已移入回收区，请恢复后再访问')
    }
    const row = await tx.projectHistoryAccessGrant.create({
      data: historyGrantCreateData({
        id: `pha_${randomUUID()}`,
        scope,
        historyId: input.historyId,
        purpose: input.purpose,
        expiresAt: dateOfInput(input.expiresAt),
        createdByUserId: input.createdByUserId,
        createdAt: dateOfInput(input.createdAt),
      }),
    })
    return historyAccessGrantOf(row)
  })
}

async function findGrantRow(
  client: ConnectedBusinessClient,
  scope: ProjectHistoryScope,
  grantId: string,
): Promise<ProjectHistoryAccessGrantRecord | null> {
  const row = await client.projectHistoryAccessGrant.findFirst({
    where: { ...scopeWhere(scope), id: grantId },
  })
  return row ? historyAccessGrantOf(row) : null
}

async function dueForPurgeRows(
  client: ConnectedBusinessClient,
  scope: ProjectHistoryScope,
  now: string,
  limit: number,
  actorId?: string,
): Promise<ProjectHistoryRecord[]> {
  const query = purgeCandidates(scope, dateOfInput(now), limit, actorId)
  const rows = await client.projectHistoryVersion.findMany(query)
  return rows.map(historyRecordOf)
}

export async function connectProjectHistoryStore(projectUrl: string): Promise<ProjectHistoryStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  return {
    textMetadata: (s, user, ids) =>
      adminSqlSelect(
        projectUrl,
        `SELECT id,subtitle_length AS length,subtitle_sha256 AS sha256
 FROM business.project_history_versions WHERE workspace_id=$1 AND owner_namespace=$2 AND workbench='cy' AND project_id=$3
 AND created_by_user_id=$4 AND id=ANY($5::text[]) AND subtitle_length IS NOT NULL AND purged_at IS NULL AND deleted_at IS NULL`,
        [s.workspaceId, s.ownerNamespace, s.projectId, user, ids],
      ),
    readText: (s, user, id, version) =>
      adminSqlSelect(
        projectUrl,
        `SELECT id,subtitle_length AS length,subtitle_sha256 AS sha256,subtitle_srt AS text
 FROM business.project_history_versions WHERE workspace_id=$1 AND owner_namespace=$2 AND workbench='cy' AND project_id=$3
 AND created_by_user_id=$4 AND id=$5 AND version_no=$6 AND purged_at IS NULL AND deleted_at IS NULL`,
        [s.workspaceId, s.ownerNamespace, s.projectId, user, id, version],
      ),
    findHistory: (scope, id) => findHistoryRow(client, scope, id),
    findHistoryBySource: (scope, sourceEditId, renderId) =>
      findHistoryBySourceRow(client, scope, sourceEditId, renderId),
    archiveHistory: (input) => archiveHistory(client, input),
    listHistories: (scope, filter) => listHistoryRows(client, scope, filter),
    listReferences: (scope, historyId) => listReferenceRows(client, scope, historyId),
    countActiveReferencesByHistory: (scope) => activeReferenceCounts(client, scope),
    findReference: (scope, historyId, referenceId) => findReferenceRow(client, scope, historyId, referenceId),
    createReference: (input) => createReference(client, input),
    releaseReference: (input) => releaseReference(client, input),
    createAccessGrant: (input) => createGrantRow(client, input),
    findAccessGrant: (scope, grantId) => findGrantRow(client, scope, grantId),
    recycleHistory: (input) => recycleHistory(client, input),
    restoreHistory: (input) => restoreHistory(client, input),
    purgeExpired: (input) => purgeExpired(client, input),
    listDueForPurge: (scope, now, limit, actorId) => dueForPurgeRows(client, scope, now, limit, actorId),
    async disconnect() {
      await client.$disconnect()
    },
  }
}
