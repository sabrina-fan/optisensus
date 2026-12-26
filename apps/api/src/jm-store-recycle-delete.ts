import { randomUUID } from 'node:crypto'
import type { BusinessModels, BusinessTransaction } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmTaskDeletionRecord } from './jm-store-recycle-records.js'
import {
  createdTaskState,
  readRecycleTarget,
  requiredRow,
  taskDeleteBusy,
  type Row,
} from './jm-store-recycle-shared.js'
import type { JmDeleteTaskStoreInput } from './jm-store-recycle-types.js'
import type { JmTaskDeletionRecord } from './jm/recycle-types.js'
import type { JmTaskMediaRecord, JmTaskRecord } from './jm/types.js'
import { taskSummaryView } from './jm/views.js'

async function markTaskDeleted(
  transaction: BusinessModels,
  input: JmDeleteTaskStoreInput,
  taskRow: Row,
): Promise<void> {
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
  if (updated.count !== 1) throw new JmStoreConflictError('task_conflict')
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
      where: { id: String(existing.id), ...input.scope, state: 'restored' },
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

function replayDeletion(
  deletion: Row | null,
  version: number,
  expectedVersion: number | undefined,
): JmTaskDeletionRecord {
  if (deletion?.state !== 'deleted') throw new JmStoreConflictError('state_conflict')
  const record = toJmTaskDeletionRecord(deletion)
  if (record.summary.version !== version) throw new JmStoreConflictError('state_conflict')
  if (expectedVersion !== undefined && expectedVersion !== version - 1) {
    throw new JmStoreConflictError('task_conflict')
  }
  return record
}

export async function deleteTaskTransaction(
  transaction: BusinessTransaction,
  input: JmDeleteTaskStoreInput,
): Promise<JmTaskDeletionRecord> {
  const { task, deletion } = await readRecycleTarget(transaction, input)
  const version = Number(task.version)
  if (task.deletedAt !== null) {
    return replayDeletion(deletion, version, input.expectedVersion)
  }
  if (input.expectedVersion !== undefined && version !== input.expectedVersion) {
    throw new JmStoreConflictError('task_conflict')
  }
  if (deletion && deletion.state !== 'restored') throw new JmStoreConflictError('state_conflict')
  if (await taskDeleteBusy(transaction, input.taskId, input.scope, task)) {
    throw new JmStoreConflictError('task_delete_busy')
  }
  await markTaskDeleted(transaction, input, task)
  const latest = await createdTaskState(transaction, input.taskId, input.scope)
  return saveDeletion(transaction, input, deletion, latest)
}
