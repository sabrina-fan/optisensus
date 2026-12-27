import type { BusinessModels, BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { finishWardrobes, wardrobeOwners } from './jm-store-recycle-wardrobe.js'
import { toReferenceRecord } from './jm-store-reference-rows.js'
import { toJmTaskDeletionRecord } from './jm-store-recycle-records.js'
import { baseScope, isTaskOwnedHolder, requiredRow, text, type Row } from './jm-store-recycle-shared.js'
import type {
  JmAbortTaskPurgeInput,
  JmClaimTaskPurgeInput,
  JmFinishTaskPurgeInput,
  JmTaskHoldRef,
  JmTaskPurgeClaim,
  JmTaskPurgeHolds,
} from './jm-store-recycle-types.js'
import type { JmTaskDeletionRecord } from './jm/recycle-types.js'
import { taskBenchmarkHolderId } from './jm/types.js'

type ScopeInput = {
  workspaceId: string
  ownerNamespace: string
  workbench: JmTaskDeletionRecord['workbench']
  projectId: string
}

type PurgeSources = {
  taskRow: Row | null
  media: Row[]
  benchmarks: Row[]
  compositions: Row[]
  references: Row[]
  segmentVersions: Row[]
  outboxRows: Row[]
}

function holdRefFrom(value: unknown): JmTaskHoldRef | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const entry = value as Record<string, unknown>
  if (typeof entry.platformVersionId !== 'string' || typeof entry.holderId !== 'string') return null
  return { versionId: entry.platformVersionId, holderId: entry.holderId }
}

function tailFrameHolds(value: unknown): JmTaskHoldRef[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return []
  const state = value as Record<string, unknown>
  const holds: JmTaskHoldRef[] = []
  for (const part of [state.source, state.cache]) {
    const hold = holdRefFrom(part)
    if (hold) holds.push(hold)
  }
  return holds
}

function pushHold(holds: JmTaskHoldRef[], seen: Set<string>, hold: JmTaskHoldRef | null): void {
  if (!hold) return
  const key = `${hold.versionId}\u0000${hold.holderId}`
  if (seen.has(key)) return
  seen.add(key)
  holds.push(hold)
}

async function purgeSources(
  client: ConnectedBusinessClient,
  taskId: string,
  scope: ScopeInput,
): Promise<PurgeSources> {
  const [taskRow, media, benchmarks, compositions, references, segmentVersions, outboxRows] =
    await Promise.all([
      client.jmTask.findFirst({ where: { id: taskId, ...scope } }),
      client.jmTaskMedia.findMany({ where: { taskId, ...scope } }),
      client.jmTaskBenchmark.findMany({ where: { taskId, ...scope } }),
      client.jmFinalComposition.findMany({
        where: { taskId, ...scope },
        select: { id: true, holderId: true, platformVersionId: true },
      }),
      client.jmTaskReference.findMany({ where: { taskId, ...scope } }),
      client.jmSegmentVersion.findMany({ where: { taskId, ...scope } }),
      client.jmHoldOutbox.findMany({ where: { ...baseScope(scope) } }),
    ])
  return { taskRow, media, benchmarks, compositions, references, segmentVersions, outboxRows }
}

function mediaHolds(rows: Row[], holds: JmTaskHoldRef[], seen: Set<string>): void {
  for (const row of rows) {
    pushHold(holds, seen, { versionId: text(row.platformVersionId), holderId: text(row.holderId) })
  }
}

function benchmarkHolds(taskId: string, rows: Row[], holds: JmTaskHoldRef[], seen: Set<string>): void {
  for (const row of rows) {
    if (row.status === 'registered' && typeof row.platformVersionId === 'string') {
      pushHold(holds, seen, {
        versionId: row.platformVersionId,
        holderId: taskBenchmarkHolderId(taskId),
      })
    }
  }
}

function referenceHolds(rows: Row[], holds: JmTaskHoldRef[], seen: Set<string>): void {
  // 移除仅标记 removed，处理版本仍由本任务持有。复制换装有独立的引用号。
  for (const row of rows) {
    const { id, revision, processed } = toReferenceRecord(row)
    if (processed.holderId !== `jm-ref:${id}:${revision}`) throw new Error('JM 参考持有者不匹配')
    pushHold(holds, seen, { versionId: processed.platformVersionId, holderId: processed.holderId })
  }
}

function outboxHolds(taskId: string, rows: Row[], holds: JmTaskHoldRef[], seen: Set<string>): string[] {
  const ids: string[] = []
  for (const row of rows) {
    const holderId = text(row.holderId)
    if (!isTaskOwnedHolder(taskId, holderId)) continue
    ids.push(text(row.id))
    if (row.status === 'pending' || row.status === 'dead') {
      pushHold(holds, seen, { versionId: text(row.platformVersionId), holderId, releaseOnly: true })
    }
  }
  return ids
}

export async function collectPurgeHolds(
  client: ConnectedBusinessClient,
  taskId: string,
  scope: ScopeInput,
): Promise<JmTaskPurgeHolds> {
  const sources = await purgeSources(client, taskId, scope)
  const holds: JmTaskHoldRef[] = []
  const seen = new Set<string>()
  mediaHolds(sources.media, holds, seen)
  benchmarkHolds(taskId, sources.benchmarks, holds, seen)
  mediaHolds(sources.segmentVersions, holds, seen)
  referenceHolds(sources.references, holds, seen)
  // 成片的项目资产及交付归档独立持有，保留授权与归档历史。
  for (const row of sources.compositions) {
    if (row.holderId !== `jm-final:${text(row.id)}`) throw new Error('JM 成片持有者不匹配')
    pushHold(holds, seen, { versionId: text(row.platformVersionId), holderId: row.holderId })
  }
  for (const { hold, nextTaskId } of await wardrobeOwners(client, taskId, scope)) {
    if (nextTaskId === null) pushHold(holds, seen, hold)
  }
  for (const hold of tailFrameHolds(sources.taskRow?.tailFrameState)) pushHold(holds, seen, hold)
  const outboxIds = outboxHolds(taskId, sources.outboxRows, holds, seen)
  return { holds, outboxIds }
}

function settledClaim(deletionRow: Row | null): JmTaskPurgeClaim | null {
  if (deletionRow?.state === 'purged') {
    return { kind: 'purged', deletion: toJmTaskDeletionRecord(deletionRow) }
  }
  if (deletionRow?.state === 'purging') {
    return { kind: 'purging', deletion: toJmTaskDeletionRecord(deletionRow) }
  }
  return null
}

function requireClaimable(taskRow: Row | null, deletionRow: Row | null, input: JmClaimTaskPurgeInput): Row {
  if (!taskRow) throw new JmStoreConflictError('task_not_found')
  if (taskRow.deletedAt === null) throw new JmStoreConflictError('task_not_deleted')
  if (!deletionRow) throw new JmStoreConflictError('state_conflict')
  if (deletionRow.state !== 'deleted') throw new JmStoreConflictError('state_conflict')
  if (input.expectedVersion !== undefined && Number(taskRow.version) !== input.expectedVersion) {
    throw new JmStoreConflictError('task_conflict')
  }
  return deletionRow
}

function claimOutcome(updatedCount: number, latest: Row | null): JmTaskPurgeClaim {
  if (updatedCount === 1) {
    return { kind: 'claimed', deletion: toJmTaskDeletionRecord(requiredRow(latest)) }
  }
  const settled = settledClaim(latest)
  if (settled) return settled
  throw new JmStoreConflictError('task_conflict')
}

export async function claimPurgeTransaction(
  transaction: BusinessModels,
  input: JmClaimTaskPurgeInput,
): Promise<JmTaskPurgeClaim> {
  const [taskRow, deletionRow] = await Promise.all([
    transaction.jmTask.findFirst({ where: { id: input.taskId, ...input.scope } }),
    transaction.jmTaskDeletion.findFirst({ where: { taskId: input.taskId, ...input.scope } }),
  ])
  const settled = settledClaim(deletionRow)
  if (settled) return settled
  const claimable = requireClaimable(taskRow, deletionRow, input)
  const updated = await transaction.jmTaskDeletion.updateMany({
    where: { id: String(claimable.id), ...input.scope, state: 'deleted' },
    data: { state: 'purging', purgeStartedAt: input.now, updatedAt: input.now },
  })
  const latest = await transaction.jmTaskDeletion.findFirst({
    where: { taskId: input.taskId, ...input.scope },
  })
  return claimOutcome(updated.count, latest)
}

async function taskVersionForPurge(
  transaction: BusinessModels,
  input: JmFinishTaskPurgeInput,
  deletion: JmTaskDeletionRecord,
): Promise<number> {
  const taskRow = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...input.scope },
  })
  return taskRow ? Number(taskRow.version) : deletion.summary.version
}

async function markDeletionPurged(
  transaction: BusinessModels,
  input: JmFinishTaskPurgeInput,
  deletion: JmTaskDeletionRecord,
  version: number,
): Promise<void> {
  const trace = [
    ...deletion.trace,
    {
      action: 'purged' as const,
      at: input.now.toISOString(),
      actorUserId: input.userId,
      version,
    },
  ]
  await transaction.jmTaskDeletion.updateMany({
    where: { id: input.deletionId, ...input.scope, state: 'purging' },
    data: {
      state: 'purged',
      purgedAt: input.now,
      purgedByUserId: input.userId,
      purgeStartedAt: null,
      trace,
      updatedAt: input.now,
    },
  })
}

async function outboxIdsForTask(
  transaction: BusinessModels,
  input: JmFinishTaskPurgeInput,
): Promise<string[]> {
  const rows = await transaction.jmHoldOutbox.findMany({
    where: { ...baseScope(input.scope) },
  })
  return rows.filter((row) => isTaskOwnedHolder(input.taskId, text(row.holderId))).map((row) => text(row.id))
}

async function clearTaskChildren(
  transaction: BusinessModels,
  input: JmFinishTaskPurgeInput,
  outboxIds: string[],
): Promise<void> {
  await Promise.all([
    transaction.jmEditorDraft.deleteMany({ where: { taskId: input.taskId, ...input.scope } }),
    transaction.jmTaskReference.deleteMany({ where: { taskId: input.taskId, ...input.scope } }),
    transaction.jmReferenceUpload.deleteMany({ where: { taskId: input.taskId, ...input.scope } }),
    transaction.jmTaskMedia.deleteMany({ where: { taskId: input.taskId, ...input.scope } }),
    transaction.jmTaskBenchmark.deleteMany({ where: { taskId: input.taskId, ...input.scope } }),
    transaction.jmTranscription.deleteMany({ where: { taskId: input.taskId, ...input.scope } }),
    transaction.jmPaceMeasurement.deleteMany({ where: { taskId: input.taskId, ...input.scope } }),
    transaction.jmSegmentUpload.deleteMany({ where: { taskId: input.taskId, ...input.scope } }),
    transaction.jmSegmentVersion.deleteMany({ where: { taskId: input.taskId, ...input.scope } }),
    transaction.jmSegmentReview.deleteMany({ where: { taskId: input.taskId, ...input.scope } }),
    transaction.jmSegmentConfirmation.deleteMany({ where: { taskId: input.taskId, ...input.scope } }),
    outboxIds.length === 0
      ? Promise.resolve()
      : transaction.jmHoldOutbox.deleteMany({ where: { id: { in: outboxIds } } }),
    transaction.jmTask.deleteMany({ where: { id: input.taskId, ...input.scope } }),
  ])
}

export async function finishPurgeTransaction(
  transaction: BusinessTransaction,
  input: JmFinishTaskPurgeInput,
): Promise<JmTaskDeletionRecord> {
  const deletionRow = await transaction.jmTaskDeletion.findFirst({
    where: { id: input.deletionId, taskId: input.taskId, ...input.scope },
  })
  if (!deletionRow || deletionRow.state !== 'purging') {
    throw new JmStoreConflictError('state_conflict')
  }
  const deletion = toJmTaskDeletionRecord(deletionRow)
  const version = await taskVersionForPurge(transaction, input, deletion)
  await markDeletionPurged(transaction, input, deletion, version)
  const outboxIds = await outboxIdsForTask(transaction, input)
  await finishWardrobes(transaction, input)
  await clearTaskChildren(transaction, input, outboxIds)
  const purged = await transaction.jmTaskDeletion.findFirst({
    where: { id: input.deletionId, ...input.scope },
  })
  return toJmTaskDeletionRecord(requiredRow(purged))
}

export async function abortTaskPurgeStore(
  client: ConnectedBusinessClient,
  input: JmAbortTaskPurgeInput,
): Promise<JmTaskDeletionRecord> {
  await client.jmTaskDeletion.updateMany({
    where: { id: input.deletionId, taskId: input.taskId, ...input.scope, state: 'purging' },
    data: { state: 'deleted', purgeStartedAt: null, updatedAt: input.now },
  })
  const row = await client.jmTaskDeletion.findFirst({
    where: { id: input.deletionId, taskId: input.taskId, ...input.scope },
  })
  return toJmTaskDeletionRecord(requiredRow(row))
}
