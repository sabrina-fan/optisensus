import type { ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { deleteTaskTransaction } from './jm-store-recycle-delete.js'
import {
  abortTaskPurgeStore,
  claimPurgeTransaction,
  collectPurgeHolds,
  finishPurgeTransaction,
} from './jm-store-recycle-purge.js'
import { toJmTaskDeletionRecord } from './jm-store-recycle-records.js'
import { restoreTaskTransaction } from './jm-store-recycle-restore.js'
import type {
  JmAbortTaskPurgeInput,
  JmClaimTaskPurgeInput,
  JmDeleteTaskStoreInput,
  JmFinishTaskPurgeInput,
  JmRestoreTaskStoreInput,
  JmTaskPurgeClaim,
  JmTaskPurgeHolds,
} from './jm-store-recycle-types.js'
import type { JmProjectScope } from './jm-store-types.js'
import type { JmTaskDeletionRecord } from './jm/recycle-types.js'
import type { JmTaskMediaRecord, JmTaskRecord } from './jm/types.js'

export function recycleStoreOperations(client: ConnectedBusinessClient) {
  return {
    async listTaskTrash(scope: JmProjectScope): Promise<JmTaskDeletionRecord[]> {
      const rows = await client.jmTaskDeletion.findMany({
        where: { ...scope, state: 'deleted' },
        orderBy: [{ deletedAt: 'desc' }, { taskId: 'asc' }],
      })
      return rows.map(toJmTaskDeletionRecord)
    },
    async taskDeletionFor(taskId: string, scope: JmProjectScope): Promise<JmTaskDeletionRecord | null> {
      const row = await client.jmTaskDeletion.findFirst({ where: { taskId, ...scope } })
      return row ? toJmTaskDeletionRecord(row) : null
    },
    async deleteTask(input: JmDeleteTaskStoreInput): Promise<JmTaskDeletionRecord> {
      return client.$transaction((transaction) => deleteTaskTransaction(transaction, input))
    },
    async restoreTask(
      input: JmRestoreTaskStoreInput,
    ): Promise<{ task: JmTaskRecord; media: JmTaskMediaRecord[] }> {
      try {
        return await client.$transaction((transaction) => restoreTaskTransaction(transaction, input))
      } catch (error) {
        if (error instanceof JmStoreConflictError) throw error
        throw new JmStoreConflictError('task_restore_failed')
      }
    },
    async claimTaskPurge(input: JmClaimTaskPurgeInput): Promise<JmTaskPurgeClaim> {
      return client.$transaction((transaction) => claimPurgeTransaction(transaction, input))
    },
    async taskPurgeHolds(taskId: string, scope: JmProjectScope): Promise<JmTaskPurgeHolds> {
      return collectPurgeHolds(client, taskId, scope)
    },
    async finishTaskPurge(input: JmFinishTaskPurgeInput): Promise<JmTaskDeletionRecord> {
      return client.$transaction((transaction) => finishPurgeTransaction(transaction, input))
    },
    async abortTaskPurge(input: JmAbortTaskPurgeInput): Promise<JmTaskDeletionRecord> {
      return abortTaskPurgeStore(client, input)
    },
  }
}
