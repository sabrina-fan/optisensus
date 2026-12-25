import { randomUUID } from 'node:crypto'
import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import {
  historyAccessGrantOf,
  historyCreateData,
  historyGrantCreateData,
  historyRecordOf,
  historyReferenceCreateData,
  historyReferenceOf,
  scopeColumns,
} from './project-history/records.ts'
import type { ProjectHistoryArchiveStoreInput, ProjectHistoryStore } from './project-history-store-types.ts'
import type {
  ProjectHistoryAccessGrantRecord,
  ProjectHistoryRecord,
  ProjectHistoryReferenceRecord,
  ProjectHistoryScope,
} from './project-history/types.ts'

type Row = Record<string, unknown>

export type { ProjectHistoryStore } from './project-history-store-types.ts'

function checkedScope(scope: ProjectHistoryScope): ProjectHistoryScope {
  const valid =
    scope.workbench === 'cy' &&
    scope.workspaceId.length > 0 &&
    scope.ownerNamespace.length > 0 &&
    scope.projectId.length > 0
  if (!valid) throw new Error('历史数据范围无效')
  return scope
}

function scopeWhere(scope: ProjectHistoryScope): Row {
  return scopeColumns(checkedScope(scope))
}

function dateOfInput(iso: string): Date {
  const value = new Date(iso)
  if (Number.isNaN(value.getTime())) throw new Error('历史时间无效')
  return value
}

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
      scope,
      versionNo,
      title: input.title,
      styleName: input.styleName,
      category: input.category,
      fileName: input.fileName,
      sourceEditId: input.sourceEditId,
      sourceFlowVersion: input.sourceFlowVersion,
      sourceApprovalId: input.sourceApprovalId,
      renderId: input.renderId,
      outputVersionId: input.outputVersionId,
      outputSha256: input.outputSha256,
      outputBytes: input.outputBytes,
      width: input.width,
      height: input.height,
      fps: input.fps,
      frames: input.frames,
      durationSeconds: input.durationSeconds,
      createdByUserId: input.createdByUserId,
      createdAt: dateOfInput(input.createdAt),
    })
    return tx.projectHistoryVersion.create({ data })
  })
  return { record: historyRecordOf(createdRow), created: true }
}

async function createReference(
  client: ConnectedBusinessClient,
  input: {
    scope: ProjectHistoryScope
    historyId: string
    holderId: string
    createdByUserId: string
    createdAt: string
  },
): Promise<{ record: ProjectHistoryReferenceRecord; created: boolean }> {
  const scope = checkedScope(input.scope)
  const existing = await client.projectHistoryReference.findFirst({
    where: { ...scopeWhere(scope), historyId: input.historyId, holderId: input.holderId, state: 'active' },
  })
  if (existing) return { record: historyReferenceOf(existing), created: false }
  const row = await client.projectHistoryReference.create({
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
}

async function releaseReference(
  client: ConnectedBusinessClient,
  input: {
    scope: ProjectHistoryScope
    historyId: string
    referenceId: string
    releasedByUserId: string
    releasedAt: string
  },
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
  input: {
    scope: ProjectHistoryScope
    historyId: string
    deletedByUserId: string
    deletedAt: string
    expiresAt: string
  },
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
  input: {
    scope: ProjectHistoryScope
    historyId: string
    restoredByUserId: string
    restoredAt: string
  },
): Promise<ProjectHistoryRecord | null> {
  const scope = checkedScope(input.scope)
  const at = dateOfInput(input.restoredAt)
  const row = await client.projectHistoryVersion.updateMany({
    where: { ...scopeWhere(scope), id: input.historyId, deletedAt: { not: null }, purgedAt: null },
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
    return existing ? historyRecordOf(existing) : null
  }
  const updated = await client.projectHistoryVersion.findFirst({
    where: { ...scopeWhere(scope), id: input.historyId },
  })
  return updated ? historyRecordOf(updated) : null
}

async function markPurged(
  client: ConnectedBusinessClient,
  input: {
    scope: ProjectHistoryScope
    historyId: string
    purgedByUserId: string
    purgedAt: string
  },
): Promise<ProjectHistoryRecord | null> {
  const scope = checkedScope(input.scope)
  const at = dateOfInput(input.purgedAt)
  const updated = await client.$transaction(async (tx) => {
    await tx.projectHistoryVersion.updateMany({
      where: { ...scopeWhere(scope), id: input.historyId, purgedAt: null },
      data: { purgedAt: at, purgedByUserId: input.purgedByUserId, updatedAt: at },
    })
    await tx.projectHistoryAccessGrant.updateMany({
      where: { ...scopeWhere(scope), historyId: input.historyId, revokedAt: null },
      data: {
        revokedAt: at,
        revokedByUserId: input.purgedByUserId,
        revokeReason: '到期清理',
      },
    })
    return tx.projectHistoryVersion.findFirst({
      where: { ...scopeWhere(scope), id: input.historyId },
    })
  })
  return updated ? historyRecordOf(updated) : null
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
  input: {
    scope: ProjectHistoryScope
    historyId: string
    purpose: 'preview' | 'download'
    expiresAt: string
    createdByUserId: string
    createdAt: string
  },
): Promise<ProjectHistoryAccessGrantRecord> {
  const row = await client.projectHistoryAccessGrant.create({
    data: historyGrantCreateData({
      id: `pha_${randomUUID()}`,
      scope: checkedScope(input.scope),
      historyId: input.historyId,
      purpose: input.purpose,
      expiresAt: dateOfInput(input.expiresAt),
      createdByUserId: input.createdByUserId,
      createdAt: dateOfInput(input.createdAt),
    }),
  })
  return historyAccessGrantOf(row)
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
): Promise<ProjectHistoryRecord[]> {
  const rows = await client.projectHistoryVersion.findMany({
    where: {
      ...scopeWhere(scope),
      deletedAt: { not: null },
      purgedAt: null,
      expiresAt: { lte: dateOfInput(now) },
    },
    orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
    take: limit,
  })
  return rows.map(historyRecordOf)
}

export async function connectProjectHistoryStore(projectUrl: string): Promise<ProjectHistoryStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  return {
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
    markPurged: (input) => markPurged(client, input),
    listDueForPurge: (scope, now, limit) => dueForPurgeRows(client, scope, now, limit),
    async disconnect() {
      await client.$disconnect()
    },
  }
}
