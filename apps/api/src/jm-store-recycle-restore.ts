import type { BusinessModels } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmTaskDeletionRecord } from './jm-store-recycle-records.js'
import { activeTaskResult, requiredRow, type Row } from './jm-store-recycle-shared.js'
import type { JmRestoreTaskStoreInput } from './jm-store-recycle-types.js'
import type { JmTaskMediaRecord, JmTaskRecord } from './jm/types.js'

type RestoredResult = { task: JmTaskRecord; media: JmTaskMediaRecord[] }

type RestoreTarget =
  | { kind: 'done'; result: RestoredResult }
  | { kind: 'ready'; taskRow: Row; deletionRow: Row }

type MarkedRestore = { kind: 'done'; result: RestoredResult } | { kind: 'updated' }

function requireDeletedDeletion(deletionRow: Row | null): Row {
  if (!deletionRow) throw new JmStoreConflictError('state_conflict')
  if (deletionRow.state === 'purged') throw new JmStoreConflictError('task_purged')
  if (deletionRow.state !== 'deleted') throw new JmStoreConflictError('state_conflict')
  return deletionRow
}

async function activeRestoreDecision(
  transaction: BusinessModels,
  taskRow: Row,
  deletionRow: Row | null,
  input: JmRestoreTaskStoreInput,
): Promise<RestoreTarget> {
  if (deletionRow?.state === 'restored') {
    if (input.expectedVersion !== undefined && Number(taskRow.version) !== input.expectedVersion) {
      throw new JmStoreConflictError('task_conflict')
    }
    return {
      kind: 'done',
      result: await activeTaskResult(transaction, taskRow, input.taskId, input.scope),
    }
  }
  if (deletionRow?.state === 'deleted') throw new JmStoreConflictError('state_conflict')
  if (deletionRow?.state === 'purging') throw new JmStoreConflictError('state_conflict')
  throw new JmStoreConflictError('task_not_deleted')
}

function transientRestoreMismatch(taskRow: Row, deletionRow: Row | null): boolean {
  if (deletionRow?.state === 'restored' && taskRow.deletedAt !== null) return true
  return deletionRow?.state === 'deleted' && taskRow.deletedAt === null
}

async function readRestoreRows(
  transaction: BusinessModels,
  input: JmRestoreTaskStoreInput,
): Promise<{ taskRow: Row | null; deletionRow: Row | null }> {
  const taskRow = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...input.scope },
  })
  const deletionRow = await transaction.jmTaskDeletion.findFirst({
    where: { taskId: input.taskId, ...input.scope },
  })
  return { taskRow, deletionRow }
}

async function restoreTarget(
  transaction: BusinessModels,
  input: JmRestoreTaskStoreInput,
): Promise<RestoreTarget> {
  let { taskRow, deletionRow } = await readRestoreRows(transaction, input)
  if (taskRow && transientRestoreMismatch(taskRow, deletionRow)) {
    ;({ taskRow, deletionRow } = await readRestoreRows(transaction, input))
  }
  if (!taskRow) {
    if (deletionRow?.state === 'purged') throw new JmStoreConflictError('task_purged')
    throw new JmStoreConflictError('task_not_found')
  }
  if (taskRow.deletedAt === null) {
    return activeRestoreDecision(transaction, taskRow, deletionRow, input)
  }
  return { kind: 'ready', taskRow, deletionRow: requireDeletedDeletion(deletionRow) }
}

async function markTaskRestored(
  transaction: BusinessModels,
  input: JmRestoreTaskStoreInput,
  currentVersion: number,
): Promise<MarkedRestore> {
  const updated = await transaction.jmTask.updateMany({
    where: {
      id: input.taskId,
      ...input.scope,
      deletedAt: { not: null },
      version: currentVersion,
    },
    data: {
      deletedAt: null,
      deletedByUserId: null,
      version: { increment: 1 },
      updatedAt: input.now,
    },
  })
  if (updated.count === 1) return { kind: 'updated' }
  const latestTask = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...input.scope },
  })
  if (latestTask && latestTask.deletedAt === null) {
    return {
      kind: 'done',
      result: await activeTaskResult(transaction, latestTask, input.taskId, input.scope),
    }
  }
  throw new JmStoreConflictError('task_conflict')
}

async function recordRestored(
  transaction: BusinessModels,
  input: JmRestoreTaskStoreInput,
  deletionRow: Row,
  nextVersion: number,
): Promise<void> {
  const trace = [
    ...toJmTaskDeletionRecord(deletionRow).trace,
    {
      action: 'restored' as const,
      at: input.now.toISOString(),
      actorUserId: input.userId,
      version: nextVersion,
    },
  ]
  const changed = await transaction.jmTaskDeletion.updateMany({
    where: { id: String(deletionRow.id), ...input.scope, state: 'deleted' },
    data: {
      state: 'restored',
      restoredAt: input.now,
      restoredByUserId: input.userId,
      trace,
      updatedAt: input.now,
    },
  })
  if (changed.count !== 1) throw new JmStoreConflictError('state_conflict')
}

export async function restoreTaskTransaction(
  transaction: BusinessModels,
  input: JmRestoreTaskStoreInput,
): Promise<RestoredResult> {
  const target = await restoreTarget(transaction, input)
  if (target.kind === 'done') return target.result
  const currentVersion = Number(target.taskRow.version)
  if (input.expectedVersion !== undefined && currentVersion !== input.expectedVersion) {
    throw new JmStoreConflictError('task_conflict')
  }
  const marked = await markTaskRestored(transaction, input, currentVersion)
  if (marked.kind === 'done') return marked.result
  await recordRestored(transaction, input, target.deletionRow, currentVersion + 1)
  const restoredTask = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...input.scope },
  })
  return activeTaskResult(transaction, requiredRow(restoredTask), input.taskId, input.scope)
}
