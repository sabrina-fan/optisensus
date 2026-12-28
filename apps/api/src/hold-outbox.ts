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

function claimable(now: Date, ignoreBackoff = false) {
  return {
    status: 'pending',
    AND: ignoreBackoff ? [leaseFree(now)] : [leaseFree(now), dueWhere(now)],
  }
}

function activeLease(owner: string, token: string | null | undefined, now: Date) {
  // 旧记录可能没有令牌。省略令牌只能匹配这些记录，不能放宽到同名执行者的新租约。
  return { leaseOwner: owner, leaseToken: token ?? null, leaseExpiresAt: { gt: now } }
}

function leaseCondition(now: Date, fence?: Fence) {
  return fence === undefined ? leaseFree(now) : activeLease(fence.owner, fence.token, now)
}

type ClaimOptions = {
  readonly ignoreBackoff?: boolean
  readonly where?: Record<string, unknown>
}

async function claim(
  table: Table,
  { id, owner, now, expiresAt }: { id: string; owner: string; now: Date; expiresAt: Date },
  options?: ClaimOptions,
) {
  if (expiresAt.getTime() <= Date.now()) return null
  const leaseToken = randomUUID()
  const scope = options?.where ?? {}
  const changed = await table.updateMany({
    where: { ...scope, id, ...claimable(now, options?.ignoreBackoff) },
    data: { leaseOwner: owner, leaseToken, leaseExpiresAt: expiresAt, updatedAt: now },
  })
  if (changed.count !== 1) return null
  // 回读前可能已过期并被同名 Worker 重领，只返回本次写入的租约。
  const row = await table.findFirst({
    where: { ...scope, id, status: 'pending', ...activeLease(owner, leaseToken, new Date()) },
  })
  return expiresAt.getTime() <= Date.now() ? null : row
}

class HoldLeaseLost extends Error {}

// 捕获必须放在事务外，才能撤销等待行锁期间已过期的写入。
export async function withHoldLease<T>(run: () => Promise<T>, lost: T): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof HoldLeaseLost) return lost
    throw error
  }
}

export function requireLiveHold(expiry: unknown): asserts expiry is Date {
  if (!(expiry instanceof Date) || expiry.getTime() <= Date.now()) throw new HoldLeaseLost()
}

type Lease = { readonly leaseOwner: string; readonly leaseToken: string; readonly leaseExpiresAt: Date }
type Change =
  | { kind: 'release' | 'done'; now: Date }
  | { kind: 'attempt'; now: Date; errorCode: string | undefined }
  | { kind: 'renew'; now: Date; expiresAt: Date }
  | { kind: 'transfer'; now: Date; lease: Lease }

function leaseChange(row: Record<string, unknown>, change: Change) {
  const { now } = change
  switch (change.kind) {
    case 'renew':
      return { leaseExpiresAt: change.expiresAt, updatedAt: now }
    case 'transfer':
      return { ...change.lease, updatedAt: now }
    case 'release':
      return { ...clearLease, updatedAt: now }
    case 'done':
      return { status: 'done', completedAt: now, updatedAt: now, ...clearFailure, ...clearLease }
    case 'attempt': {
      const attempts = Number(row.attempts)
      const dead = attempts + 1 >= Math.max(1, Number(row.maxAttempts))
      return {
        attempts: attempts + 1,
        status: dead ? 'dead' : 'pending',
        nextAttemptAt: dead ? null : new Date(now.getTime() + backoffMs(attempts)),
        lastErrorCode: normalizeErrorCode(change.errorCode),
        deadLetteredAt: dead ? now : null,
        updatedAt: now,
        ...clearLease,
      }
    }
  }
}

export async function writeHoldInTransaction(
  table: Table,
  key: { readonly id: string },
  fence: Fence | undefined,
  change: Change,
) {
  const pending = { ...key, status: 'pending' }
  const row = await table.findFirst({ where: { ...pending, ...leaseCondition(new Date(), fence) } })
  if (!row) return false
  const expiry = row.leaseExpiresAt
  if (fence) {
    requireLiveHold(expiry)
    if (change.kind === 'renew') {
      requireLiveHold(change.expiresAt)
      if (change.expiresAt <= expiry) return true
    }
  }
  const changed = await table.updateMany({
    where: {
      ...pending,
      attempts: row.attempts,
      ...leaseCondition(new Date(), fence),
      // 续租只能从读到的期限前进，晚到心跳不能覆盖更新的租期。
      ...(change.kind === 'renew' ? { leaseExpiresAt: expiry } : {}),
    },
    data: leaseChange(row, change),
  })
  if (changed.count !== 1) return false
  if (fence) requireLiveHold(expiry)
  if (change.kind === 'transfer') requireLiveHold(change.lease.leaseExpiresAt)
  return true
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
  const write = (id: string, fence: Fence | undefined, change: Change) =>
    withHoldLease(() => transaction((tx) => writeHoldInTransaction(tx, { id }, fence, change)), false)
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
    claimOutboxLease: async (
      id: string,
      owner: string,
      now: Date,
      expiresAt: Date,
      options?: ClaimOptions,
    ) => {
      const row = await claim(table, { id, owner, now, expiresAt }, options)
      return row === null ? null : decode(row)
    },
    renewOutboxLease: (id: string, owner: string, now: Date, expiresAt: Date, token?: string | null) =>
      write(id, { owner, token: token ?? null }, { kind: 'renew', now, expiresAt }),
    releaseOutboxLease: async (id: string, owner: string, now: Date, token?: string | null) => {
      await write(id, { owner, token: token ?? null }, { kind: 'release', now })
    },
    markOutboxDone: (id: string, now: Date, options?: { readonly fence?: Fence }) =>
      write(id, options?.fence, { kind: 'done', now }),
    markOutboxAttempt: (id: string, now: Date, options?: AttemptOptions) =>
      write(id, options?.fence, { kind: 'attempt', now, errorCode: options?.errorCode }),
    requeueOutbox: (id: string, now: Date = new Date()) => requeue(table, id, now),
  }
}
