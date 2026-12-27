import type { BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { deleteTaskTransaction } from './jm-store-recycle-delete.js'
import { abortTaskPurgeStore, collectPurgeHolds, finishPurgeTransaction } from './jm-store-recycle-purge.js'
import { toJmTaskDeletionRecord } from './jm-store-recycle-records.js'
import { lockRecycleTask } from './jm-store-recycle-shared.js'
import { restoreTaskTransaction } from './jm-store-recycle-restore.js'
import type {
  JmAbortTaskPurgeInput,
  JmClaimTaskPurgeInput,
  JmPurgeOwner,
  JmDeleteTaskStoreInput,
  JmFinishTaskPurgeInput,
  JmRestoreTaskStoreInput,
  JmTaskPurgeClaim,
  JmTaskPurgeHolds,
} from './jm-store-recycle-types.js'
import type { JmProjectScope } from './jm-store-types.js'
import type { JmTaskDeletionRecord } from './jm/recycle-types.js'
import type { JmTaskMediaRecord, JmTaskRecord } from './jm/types.js'

// 每次外部操作之前续租。平台请求配置最多 600 秒，另留一分钟给响应处理。
const PURGE_LEASE_MS = 660_000

async function renewPurge(
  client: ConnectedBusinessClient,
  input: JmClaimTaskPurgeInput,
  owner: JmPurgeOwner,
) {
  const now = new Date()
  const changed = await client.jmTaskDeletion.updateMany({
    where: {
      id: owner.deletionId,
      taskId: input.taskId,
      ...input.scope,
      state: 'purging',
      purgeStartedAt: owner.startedAt,
      updatedAt: { gt: new Date(now.getTime() - PURGE_LEASE_MS) },
    },
    data: { updatedAt: now },
  })
  if (changed.count !== 1) throw new JmStoreConflictError('state_conflict')
}

async function validatePurgeTarget(
  tx: BusinessTransaction,
  input: JmClaimTaskPurgeInput,
  deletion: JmTaskDeletionRecord | null,
) {
  const { taskId, scope } = input
  const task = await tx.jmTask.findFirst({ where: { id: taskId, ...scope } })
  if (!task) throw new JmStoreConflictError('task_not_found')
  if (task.deletedAt === null) throw new JmStoreConflictError('task_not_deleted')
  if (
    !deletion ||
    (deletion.state !== 'deleted' && deletion.state !== 'purging') ||
    deletion.summary.version !== Number(task.version)
  )
    throw new JmStoreConflictError('state_conflict')
  if (input.expectedVersion !== undefined && input.expectedVersion !== deletion.summary.version)
    throw new JmStoreConflictError('task_conflict')
  return deletion
}

async function claimPurgeTransaction(
  tx: BusinessTransaction,
  input: JmClaimTaskPurgeInput,
  client: ConnectedBusinessClient,
): Promise<JmTaskPurgeClaim> {
  const { taskId, scope, now } = input
  await lockRecycleTask(tx, taskId)
  const row = await tx.jmTaskDeletion.findFirst({ where: { taskId, ...scope } })
  const current = row ? toJmTaskDeletionRecord(row) : null
  if (current?.state === 'purged') return { kind: 'purged', deletion: current }
  const deletion = await validatePurgeTarget(tx, input, current)
  const resumed = deletion.state === 'purging'
  const updatedAt = new Date(deletion.updatedAt)
  if (resumed && deletion.purgeStartedAt !== null && updatedAt.getTime() > now.getTime() - PURGE_LEASE_MS)
    return { kind: 'purging', deletion }
  const startedAt = new Date(Math.max(now.getTime(), updatedAt.getTime() + 1))
  const changed = await tx.jmTaskDeletion.updateMany({
    where: {
      id: deletion.id,
      ...scope,
      state: deletion.state,
      updatedAt,
      purgeStartedAt: deletion.purgeStartedAt,
    },
    data: { state: 'purging', purgeStartedAt: startedAt, updatedAt: startedAt },
  })
  if (changed.count !== 1) throw new JmStoreConflictError('state_conflict')
  const owner = { deletionId: deletion.id, startedAt }
  return {
    kind: 'claimed',
    resumed,
    deletion: {
      ...deletion,
      state: 'purging',
      purgeStartedAt: startedAt.toISOString(),
      updatedAt: startedAt.toISOString(),
    },
    renew: () => renewPurge(client, input, owner),
  }
}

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
      return client.$transaction((transaction) => claimPurgeTransaction(transaction, input, client))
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
