import type { BusinessModels, BusinessTransaction } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmTaskDeletionRecord } from './jm-store-recycle-records.js'
import { activeTaskResult, readRecycleTarget, requiredRow, type Row } from './jm-store-recycle-shared.js'
import type { JmRestoreTaskStoreInput } from './jm-store-recycle-types.js'
import type { JmTaskDeletionRecord } from './jm/recycle-types.js'
import type { JmTaskMediaRecord, JmTaskRecord } from './jm/types.js'

type RestoredResult = { task: JmTaskRecord; media: JmTaskMediaRecord[] }

async function markTaskRestored(
  transaction: BusinessModels,
  input: JmRestoreTaskStoreInput,
  currentVersion: number,
): Promise<void> {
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
  if (updated.count !== 1) throw new JmStoreConflictError('task_conflict')
}

async function recordRestored(
  transaction: BusinessModels,
  input: JmRestoreTaskStoreInput,
  deletion: JmTaskDeletionRecord,
  nextVersion: number,
): Promise<void> {
  const trace = [
    ...deletion.trace,
    {
      action: 'restored' as const,
      at: input.now.toISOString(),
      actorUserId: input.userId,
      version: nextVersion,
    },
  ]
  const changed = await transaction.jmTaskDeletion.updateMany({
    where: { id: deletion.id, ...input.scope, state: 'deleted' },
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

function validateRestoreTrace(deletion: JmTaskDeletionRecord): void {
  const version = deletion.summary.version
  const restored = deletion.state === 'restored'
  const deleted = deletion.trace.at(restored ? -2 : -1)
  if (deleted?.action !== 'deleted' || deleted.version !== version) {
    throw new JmStoreConflictError('state_conflict')
  }
  if (!restored) return
  const last = deletion.trace.at(-1)
  if (last?.action !== 'restored' || last.version !== version + 1) {
    throw new JmStoreConflictError('state_conflict')
  }
}

function validateRestore(
  task: Row,
  deletion: JmTaskDeletionRecord,
  expectedVersion: number | undefined,
): void {
  const version = deletion.summary.version
  const current = Number(task.version)
  const active = task.deletedAt === null
  const complete = active && deletion.state === 'restored'
  if (
    expectedVersion !== undefined &&
    expectedVersion !== version &&
    !(complete && expectedVersion === current)
  ) {
    throw new JmStoreConflictError('task_conflict')
  }
  validateRestoreTrace(deletion)
  // 只有两边都已恢复时，才允许后续编辑推进任务版本。
  const requiredVersion = active ? version + 1 : version
  if (complete ? current < requiredVersion : current !== requiredVersion) {
    throw new JmStoreConflictError('state_conflict')
  }
}

export async function restoreTaskTransaction(
  transaction: BusinessTransaction,
  input: JmRestoreTaskStoreInput,
): Promise<RestoredResult> {
  const { task, deletion } = await readRecycleTarget(transaction, input)
  if (!deletion && task.deletedAt === null) throw new JmStoreConflictError('task_not_deleted')
  if (deletion?.state !== 'deleted' && deletion?.state !== 'restored') {
    throw new JmStoreConflictError('state_conflict')
  }
  const record = toJmTaskDeletionRecord(deletion)
  validateRestore(task, record, input.expectedVersion)
  let current = task
  if (task.deletedAt !== null) {
    await markTaskRestored(transaction, input, record.summary.version)
    current = requiredRow(
      await transaction.jmTask.findFirst({
        where: { id: input.taskId, ...input.scope },
      }),
    )
  }
  if (record.state === 'deleted') {
    await recordRestored(transaction, input, record, record.summary.version + 1)
  }
  return activeTaskResult(transaction, current, input.taskId, input.scope)
}
