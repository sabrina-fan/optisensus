import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import type { OutboxRecord, TaskRecord } from './task-records.js'
import { toOutbox, toTask } from './task-store-codec.js'

export type WorkerTaskInput = {
  readonly now: Date
  readonly limit: number
  readonly eligible: (task: TaskRecord, outbox: readonly OutboxRecord[], now: Date) => boolean
}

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

function afterTask(cursor: TaskRecord | undefined) {
  if (!cursor) return {}
  return {
    OR: [{ updatedAt: { gt: cursor.updatedAt } }, { updatedAt: cursor.updatedAt, id: { gt: cursor.id } }],
  }
}

async function scanRows(client: BusinessModels, input: WorkerTaskInput): Promise<TaskRecord[]> {
  const pageSize = Math.max(32, input.limit)
  const found: TaskRecord[] = []
  let cursor: TaskRecord | undefined
  while (found.length < input.limit) {
    const rows = await client.businessTask.findMany({
      where: {
        operation: 'media.frame',
        OR: [
          { status: { in: [...SCAN_STATUSES] } },
          { status: 'authorization_blocked', submissionUnknown: true },
        ],
        updatedAt: { lte: input.now },
        AND: [leaseFree(input.now), afterTask(cursor)],
      },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: pageSize,
    })
    if (rows.length === 0) break
    const tasks = rows.map(toTask)
    const outbox = await client.businessTaskOutbox.findMany({
      where: { taskId: { in: tasks.map((task) => task.id) }, operation: 'submit' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
    const submissions = new Map<string, OutboxRecord[]>()
    for (const entry of outbox.map(toOutbox)) {
      const rows = submissions.get(entry.taskId)
      if (rows) rows.push(entry)
      else submissions.set(entry.taskId, [entry])
    }
    for (const task of tasks) {
      if (input.eligible(task, submissions.get(task.id) ?? [], input.now)) found.push(task)
    }
    if (rows.length < pageSize) break
    cursor = tasks.at(-1)
  }
  return found.slice(0, input.limit)
}

async function settlementRows(client: BusinessModels, input: WorkerTaskInput): Promise<TaskRecord[]> {
  // One reservation per unit. Rank by the task's last turn across all pages before applying the limit.
  const pageSize = Math.max(256, input.limit)
  const oldest: TaskRecord[] = []
  let cursor: string | undefined
  for (;;) {
    const reserved = await client.budgetReservation.findMany({
      where: {
        status: 'reserved',
        createdAt: { lte: input.now },
        ...(cursor === undefined ? {} : { taskId: { gt: cursor } }),
      },
      orderBy: { taskId: 'asc' },
      select: { taskId: true },
      take: pageSize,
    })
    const ids = [...new Set(reserved.map((entry) => String(entry.taskId)))]
    if (ids.length === 0) break
    const rows = await client.businessTask.findMany({
      where: { operation: 'media.frame', id: { in: ids }, status: 'succeeded', AND: [leaseFree(input.now)] },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: input.limit,
    })
    oldest.push(...rows.map(toTask))
    oldest.sort(byUpdatedAt).splice(input.limit)
    if (reserved.length < pageSize) break
    cursor = ids.at(-1)
  }
  return oldest
}

async function candidates(client: ConnectedBusinessClient, input: WorkerTaskInput): Promise<TaskRecord[]> {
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
      const token = randomUUID()
      const changed = await client.businessTask.updateMany({
        where: { id: taskId, ...leaseFree(now) },
        data: {
          leaseOwner: owner,
          leaseToken: token,
          leaseExpiresAt: expiresAt,
          version: { increment: 1 },
          updatedAt: now,
        },
      })
      if (changed.count !== 1) return null
      const row = await client.businessTask.findFirst({
        where: { id: taskId, leaseOwner: owner, leaseToken: token, leaseExpiresAt: { gt: new Date() } },
      })
      return row === null ? null : toTask(row)
    },
    async renewTaskLease(
      taskId: string,
      owner: string,
      expiresAt: Date,
      options?: { readonly token?: string | null; readonly now?: Date },
    ): Promise<boolean> {
      const realNow = new Date()
      const changed = await client.businessTask.updateMany({
        where: {
          id: taskId,
          leaseOwner: owner,
          leaseExpiresAt: { gt: realNow },
          ...(options !== undefined && options.token !== undefined ? { leaseToken: options.token } : {}),
        },
        data: { leaseExpiresAt: expiresAt, updatedAt: options?.now ?? realNow },
      })
      return changed.count === 1
    },
    async releaseTaskLease(taskId: string, owner: string, token?: string | null): Promise<void> {
      await client.businessTask.updateMany({
        where: {
          id: taskId,
          leaseOwner: owner,
          ...(token !== undefined ? { leaseToken: token } : {}),
        },
        data: { leaseOwner: null, leaseToken: null, leaseExpiresAt: null, updatedAt: new Date() },
      })
    },
  }
}

export function taskWorkerStoreOperations(client: ConnectedBusinessClient) {
  return claimOperations(client)
}
