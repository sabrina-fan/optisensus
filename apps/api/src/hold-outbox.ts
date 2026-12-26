import { randomUUID } from 'node:crypto'
import type { RecordDelegate } from '@optisensus/database'

type Table = Pick<RecordDelegate, 'findMany' | 'findFirst' | 'updateMany'>
type Transaction = (run: (table: Table) => Promise<boolean>) => Promise<boolean>
type Fence = { readonly owner: string; readonly token: string | null }
type AttemptOptions = { readonly errorCode?: string; readonly fence?: Fence }

const clearLease = { leaseOwner: null, leaseToken: null, leaseExpiresAt: null }
const clearFailure = { nextAttemptAt: null, lastErrorCode: null, deadLetteredAt: null }

function leaseFree(now: Date): Record<string, unknown> {
  return {
    OR: [{ leaseOwner: null }, { leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
  }
}

function dueWhere(now: Date): Record<string, unknown> {
  return { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }
}

function normalizeErrorCode(errorCode: string | undefined): string {
  return typeof errorCode === 'string' && /^[A-Z0-9_.:-]{1,80}$/u.test(errorCode)
    ? errorCode
    : 'OUTBOX_DRAIN_FAILED'
}

function backoffMs(attempts: number): number {
  return Math.min(60_000, 500 * 2 ** Math.min(20, Math.max(0, attempts)))
}

function claimable(now: Date) {
  return { status: 'pending', AND: [leaseFree(now), dueWhere(now)] }
}

function activeLease(owner: string, token: string | null | undefined, now: Date) {
  // 旧记录可能没有令牌。省略令牌只能匹配这些记录，不能放宽到同名执行者的新租约。
  return { leaseOwner: owner, leaseToken: token ?? null, leaseExpiresAt: { gt: now } }
}

export function leaseCondition(now: Date, fence?: Fence) {
  return fence === undefined ? leaseFree(now) : activeLease(fence.owner, fence.token, now)
}

async function claim(table: Table, id: string, owner: string, now: Date, expiresAt: Date) {
  const leaseToken = randomUUID()
  const changed = await table.updateMany({
    where: { id, ...claimable(now) },
    data: { leaseOwner: owner, leaseToken, leaseExpiresAt: expiresAt, updatedAt: now },
  })
  if (changed.count !== 1) return null
  // 回读前可能已过期并被同名 Worker 重领，只返回本次写入的租约。
  return table.findFirst({ where: { id, status: 'pending', ...activeLease(owner, leaseToken, new Date()) } })
}

async function markAttempt(table: Table, id: string, now: Date, options?: AttemptOptions) {
  const pending = { id, status: 'pending' }
  const row = await table.findFirst({ where: { ...pending, ...leaseCondition(new Date(), options?.fence) } })
  if (row === null) return false
  const attempts = Number(row.attempts)
  const dead = attempts + 1 >= Math.max(1, Number(row.maxAttempts))
  const changed = await table.updateMany({
    where: { ...pending, attempts, ...leaseCondition(new Date(), options?.fence) },
    data: {
      attempts: attempts + 1,
      status: dead ? 'dead' : 'pending',
      nextAttemptAt: dead ? null : new Date(now.getTime() + backoffMs(attempts)),
      lastErrorCode: normalizeErrorCode(options?.errorCode),
      deadLetteredAt: dead ? now : null,
      updatedAt: now,
      ...clearLease,
    },
  })
  return changed.count === 1
}

async function requeue(table: Table, id: string, now: Date) {
  const changed = await table.updateMany({
    where: { id, status: 'dead' },
    data: {
      status: 'pending',
      attempts: 0,
      completedAt: null,
      updatedAt: now,
      ...clearFailure,
      ...clearLease,
    },
  })
  return changed.count === 1
}

export function holdOutbox<T>(
  table: Table,
  transaction: Transaction,
  decode: (row: Record<string, unknown>) => T,
) {
  const orderBy = [{ createdAt: 'asc' }, { id: 'asc' }]
  return {
    pending: async (scope: Record<string, unknown>) => {
      const rows = await table.findMany({
        where: { ...scope, status: 'pending', ...leaseFree(new Date()) },
        orderBy,
      })
      return rows.map(decode)
    },
    claimableOutbox: async (now: Date, limit: number) => {
      const rows = await table.findMany({ where: claimable(now), orderBy, take: limit })
      return rows.map(decode)
    },
    claimOutboxLease: async (id: string, owner: string, now: Date, expiresAt: Date) => {
      const row = await claim(table, id, owner, now, expiresAt)
      return row === null ? null : decode(row)
    },
    renewOutboxLease: async (
      id: string,
      owner: string,
      now: Date,
      expiresAt: Date,
      token?: string | null,
    ) => {
      const changed = await table.updateMany({
        where: { id, status: 'pending', ...activeLease(owner, token, new Date()) },
        data: { leaseExpiresAt: expiresAt, updatedAt: now },
      })
      return changed.count === 1
    },
    releaseOutboxLease: async (id: string, owner: string, now: Date, token?: string | null) => {
      await table.updateMany({
        where: { id, status: 'pending', ...activeLease(owner, token, new Date()) },
        data: { ...clearLease, updatedAt: now },
      })
    },
    markOutboxDone: async (id: string, now: Date, options?: { readonly fence?: Fence }) => {
      const changed = await table.updateMany({
        where: { id, status: 'pending', ...leaseCondition(new Date(), options?.fence) },
        data: { status: 'done', completedAt: now, updatedAt: now, ...clearFailure, ...clearLease },
      })
      return changed.count === 1
    },
    markOutboxAttempt(id: string, now: Date, options?: AttemptOptions) {
      return transaction((tx) => markAttempt(tx, id, now, options))
    },
    requeueOutbox: (id: string, now: Date = new Date()) => requeue(table, id, now),
  }
}
