import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import type { TaskRecord } from './task-records.js'
import { toTask } from './task-store-codec.js'

type WorkerTaskInput = { readonly now: Date; readonly limit: number }

const SCAN_STATUSES = [
  'ready',
  'rate_limited',
  'dispatching',
  'awaiting_verification',
  'accepted',
  'running',
] as const

function leaseFree(now: Date): Record<string, unknown> {
  return {
    OR: [{ leaseOwner: null }, { leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
  }
}

function byUpdatedAt(a: TaskRecord, b: TaskRecord): number {
  return a.updatedAt.getTime() - b.updatedAt.getTime() || a.id.localeCompare(b.id)
}

async function scanRows(client: BusinessModels, input: WorkerTaskInput): Promise<TaskRecord[]> {
  const rows = await client.businessTask.findMany({
    where: { AND: [leaseFree(input.now), { status: { in: [...SCAN_STATUSES] } }] },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    take: input.limit * 2,
  })
  return rows.map(toTask)
}

async function settlementRows(client: BusinessModels, input: WorkerTaskInput): Promise<TaskRecord[]> {
  const reserved = await client.budgetReservation.findMany({
    where: { status: 'reserved' },
    distinct: ['taskId'],
    select: { taskId: true },
    orderBy: { taskId: 'asc' },
    take: input.limit,
  })
  const taskIds = reserved.map((row) => String(row.taskId))
  if (taskIds.length === 0) return []
  const rows = await client.businessTask.findMany({
    where: { AND: [leaseFree(input.now), { status: 'succeeded' }, { id: { in: taskIds } }] },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toTask)
}

async function candidates(client: BusinessModels, input: WorkerTaskInput): Promise<TaskRecord[]> {
  const [scan, settlement] = await Promise.all([scanRows(client, input), settlementRows(client, input)])
  const unique = new Map<string, TaskRecord>()
  for (const task of [...scan, ...settlement]) unique.set(task.id, task)
  return [...unique.values()].sort(byUpdatedAt).slice(0, input.limit)
}

function claimOperations(client: ConnectedBusinessClient) {
  return {
    listWorkerCandidates: (input: WorkerTaskInput): Promise<TaskRecord[]> => candidates(client, input),
    async claimTaskLease(
      taskId: string,
      owner: string,
      now: Date,
      expiresAt: Date,
    ): Promise<TaskRecord | null> {
      const changed = await client.businessTask.updateMany({
        where: { id: taskId, ...leaseFree(now) },
        data: { leaseOwner: owner, leaseExpiresAt: expiresAt },
      })
      if (changed.count !== 1) return null
      const row = await client.businessTask.findUnique({ where: { id: taskId } })
      return row === null ? null : toTask(row)
    },
    async renewTaskLease(taskId: string, owner: string, expiresAt: Date): Promise<boolean> {
      const changed = await client.businessTask.updateMany({
        where: { id: taskId, leaseOwner: owner },
        data: { leaseExpiresAt: expiresAt },
      })
      return changed.count === 1
    },
    async releaseTaskLease(taskId: string, owner: string): Promise<void> {
      await client.businessTask.updateMany({
        where: { id: taskId, leaseOwner: owner },
        data: { leaseOwner: null, leaseExpiresAt: null },
      })
    },
  }
}

export function taskWorkerStoreOperations(client: ConnectedBusinessClient) {
  return claimOperations(client)
}
