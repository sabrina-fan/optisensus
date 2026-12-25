import { randomUUID } from 'node:crypto'
import type { BusinessModels } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmTaskDeletionRecord } from './jm-store-recycle-records.js'
import { createdTaskState, requiredRow, taskDeleteBusy, type Row } from './jm-store-recycle-shared.js'
import type { JmDeleteTaskStoreInput } from './jm-store-recycle-types.js'
import type { JmTaskDeletionRecord } from './jm/recycle-types.js'
import type { JmTaskMediaRecord, JmTaskRecord } from './jm/types.js'
import { taskSummaryView } from './jm/views.js'

type DeleteTarget =
  | { kind: 'existing'; deletion: JmTaskDeletionRecord }
  | { kind: 'ready'; taskRow: Row; existing: Row | null }

type MarkedDelete =
  | { kind: 'existing'; deletion: JmTaskDeletionRecord }
  | {
      kind: 'updated'
      latest: { task: JmTaskRecord; media: JmTaskMediaRecord[] }
    }

async function deleteTarget(
  transaction: BusinessModels,
  input: JmDeleteTaskStoreInput,
): Promise<DeleteTarget> {
  const taskRow = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...input.scope },
  })
  if (!taskRow) {
    const deletionRow = await transaction.jmTaskDeletion.findFirst({
      where: { taskId: input.taskId, ...input.scope },
    })
    if (deletionRow?.state === 'purged') throw new JmStoreConflictError('task_purged')
    throw new JmStoreConflictError('task_not_found')
  }
  const existing = await transaction.jmTaskDeletion.findFirst({
    where: { taskId: input.taskId, ...input.scope },
  })
  if (existing?.state === 'purged') throw new JmStoreConflictError('task_purged')
  if (taskRow.deletedAt !== null) {
    if (existing?.state === 'deleted') {
      return { kind: 'existing', deletion: toJmTaskDeletionRecord(existing) }
    }
    throw new JmStoreConflictError('state_conflict')
  }
  return { kind: 'ready', taskRow, existing }
}

async function markTaskDeleted(
  transaction: BusinessModels,
  input: JmDeleteTaskStoreInput,
  taskRow: Row,
): Promise<MarkedDelete> {
  const currentVersion = Number(taskRow.version)
  const updated = await transaction.jmTask.updateMany({
    where: {
      id: input.taskId,
      ...input.scope,
      deletedAt: null,
      version: currentVersion,
    },
    data: {
      deletedAt: input.now,
      deletedByUserId: input.userId,
      version: { increment: 1 },
      updatedAt: input.now,
    },
  })
  if (updated.count === 1) {
    return { kind: 'updated', latest: await createdTaskState(transaction, input.taskId, input.scope) }
  }
  const [latestTask, latestDeletion] = await Promise.all([
    transaction.jmTask.findFirst({ where: { id: input.taskId, ...input.scope } }),
    transaction.jmTaskDeletion.findFirst({ where: { taskId: input.taskId, ...input.scope } }),
  ])
  if (latestTask?.deletedAt !== null && latestDeletion?.state === 'deleted') {
    return { kind: 'existing', deletion: toJmTaskDeletionRecord(latestDeletion) }
  }
  throw new JmStoreConflictError('task_conflict')
}

function deletionRecordData(
  input: JmDeleteTaskStoreInput,
  existing: Row | null,
  latest: { task: JmTaskRecord; media: JmTaskMediaRecord[] },
) {
  const summary = taskSummaryView(latest.task, latest.media)
  const trace = [
    ...(existing ? toJmTaskDeletionRecord(existing).trace : []),
    {
      action: 'deleted' as const,
      at: input.now.toISOString(),
      actorUserId: input.userId,
      version: latest.task.version,
    },
  ]
  return {
    state: 'deleted',
    summary,
    trace,
    deletedAt: input.now,
    deletedByUserId: input.userId,
    restoredAt: null,
    restoredByUserId: null,
    purgeStartedAt: null,
    purgedAt: null,
    purgedByUserId: null,
    updatedAt: input.now,
  }
}

async function saveDeletion(
  transaction: BusinessModels,
  input: JmDeleteTaskStoreInput,
  existing: Row | null,
  latest: { task: JmTaskRecord; media: JmTaskMediaRecord[] },
): Promise<JmTaskDeletionRecord> {
  const common = deletionRecordData(input, existing, latest)
  if (existing) {
    const changed = await transaction.jmTaskDeletion.updateMany({
      where: { id: String(existing.id), ...input.scope },
      data: common,
    })
    if (changed.count !== 1) throw new JmStoreConflictError('state_conflict')
  } else {
    await transaction.jmTaskDeletion.create({
      data: {
        id: `jmtd_${randomUUID()}`,
        taskId: input.taskId,
        ...input.scope,
        ...common,
        createdAt: input.now,
      },
    })
  }
  const deletionRow = await transaction.jmTaskDeletion.findFirst({
    where: { taskId: input.taskId, ...input.scope },
  })
  return toJmTaskDeletionRecord(requiredRow(deletionRow))
}

export async function deleteTaskTransaction(
  transaction: BusinessModels,
  input: JmDeleteTaskStoreInput,
): Promise<JmTaskDeletionRecord> {
  const target = await deleteTarget(transaction, input)
  if (target.kind === 'existing') return target.deletion
  if (input.expectedVersion !== undefined && Number(target.taskRow.version) !== input.expectedVersion) {
    throw new JmStoreConflictError('task_conflict')
  }
  if (await taskDeleteBusy(transaction, input.taskId, input.scope, target.taskRow)) {
    throw new JmStoreConflictError('task_delete_busy')
  }
  const marked = await markTaskDeleted(transaction, input, target.taskRow)
  if (marked.kind === 'existing') return marked.deletion
  return saveDeletion(transaction, input, target.existing, marked.latest)
}
