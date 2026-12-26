import { randomUUID } from 'node:crypto'
import type { BusinessModels, BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import {
  dateValue,
  numberValue,
  optionalDate,
  optionalText,
  text,
  workbenchValue,
  type Row,
} from './jm-store-records.js'
import type { JmScope } from './jm-store-types.js'
import { mediaLease, mediaLeaseOwner } from './jm/task-media-lease.js'
import type { JmHoldOutboxRecord } from './jm/types.js'

function toJmHoldOutboxRecord(row: Row): JmHoldOutboxRecord {
  if (text(row, 'operation') !== 'release') throw new Error('JM 持有出箱操作损坏')
  const status = row.status
  if (status !== 'pending' && status !== 'done' && status !== 'dead') {
    throw new Error('JM 持有出箱状态损坏')
  }
  return {
    id: text(row, 'id'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    platformVersionId: text(row, 'platformVersionId'),
    holderId: text(row, 'holderId'),
    operation: 'release',
    status,
    attempts: numberValue(row, 'attempts'),
    maxAttempts: numberValue(row, 'maxAttempts') || 3,
    leaseOwner: optionalText(row, 'leaseOwner'),
    leaseToken: optionalText(row, 'leaseToken'),
    leaseExpiresAt: optionalDate(row, 'leaseExpiresAt'),
    nextAttemptAt: optionalDate(row, 'nextAttemptAt'),
    lastErrorCode: optionalText(row, 'lastErrorCode'),
    deadLetteredAt: optionalDate(row, 'deadLetteredAt'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
    completedAt: optionalDate(row, 'completedAt'),
  }
}

type JmOutboxLeaseFence = {
  readonly owner: string
  readonly token: string | null
}

function scopeFields(scope: JmScope): JmScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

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

async function pendingOutboxOp(
  client: ConnectedBusinessClient,
  scope: JmScope,
): Promise<JmHoldOutboxRecord[]> {
  const rows = await client.jmHoldOutbox.findMany({
    where: { ...scopeFields(scope), status: 'pending', ...leaseFree(new Date()) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toJmHoldOutboxRecord)
}

async function claimableOutboxOp(
  client: ConnectedBusinessClient,
  now: Date,
  limit: number,
): Promise<JmHoldOutboxRecord[]> {
  const rows = await client.jmHoldOutbox.findMany({
    where: { status: 'pending', AND: [leaseFree(now), dueWhere(now)] },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: limit,
  })
  return rows.map(toJmHoldOutboxRecord)
}

async function claimOutboxLeaseOp(
  client: ConnectedBusinessClient,
  id: string,
  owner: string,
  now: Date,
  expiresAt: Date,
): Promise<JmHoldOutboxRecord | null> {
  const leaseToken = randomUUID()
  const changed = await client.jmHoldOutbox.updateMany({
    where: { id, status: 'pending', AND: [leaseFree(now), dueWhere(now)] },
    data: {
      leaseOwner: owner,
      leaseToken,
      leaseExpiresAt: expiresAt,
      updatedAt: now,
    },
  })
  if (changed.count !== 1) return null
  const row = await client.jmHoldOutbox.findFirst({ where: { id, leaseOwner: owner, leaseToken } })
  return row === null ? null : toJmHoldOutboxRecord(row)
}

async function renewOutboxLeaseOp(
  client: ConnectedBusinessClient,
  id: string,
  owner: string,
  lease: { readonly now: Date; readonly expiresAt: Date; readonly token?: string | null | undefined },
): Promise<boolean> {
  const realNow = new Date()
  const changed = await client.jmHoldOutbox.updateMany({
    where: {
      id,
      status: 'pending',
      leaseOwner: owner,
      leaseExpiresAt: { gt: realNow },
      ...(lease.token !== undefined ? { leaseToken: lease.token } : {}),
    },
    data: { leaseExpiresAt: lease.expiresAt, updatedAt: lease.now },
  })
  return changed.count === 1
}

async function releaseOutboxLeaseOp(
  client: ConnectedBusinessClient,
  id: string,
  owner: string,
  now: Date,
  token?: string | null,
): Promise<void> {
  await client.jmHoldOutbox.updateMany({
    where: {
      id,
      leaseOwner: owner,
      ...(token !== undefined ? { leaseToken: token } : {}),
    },
    data: {
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      updatedAt: now,
    },
  })
}

async function markOutboxDoneOp(
  client: ConnectedBusinessClient,
  id: string,
  now: Date,
  options?: { readonly fence?: JmOutboxLeaseFence },
): Promise<boolean> {
  const fence = options?.fence
  const leaseWhere =
    fence === undefined
      ? leaseFree(new Date())
      : {
          leaseOwner: fence.owner,
          leaseToken: fence.token,
          leaseExpiresAt: { gt: new Date() },
        }
  const changed = await client.jmHoldOutbox.updateMany({
    where: { id, status: 'pending', ...leaseWhere },
    data: {
      status: 'done',
      completedAt: now,
      updatedAt: now,
      nextAttemptAt: null,
      lastErrorCode: null,
      deadLetteredAt: null,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
    },
  })
  return changed.count === 1
}

async function markOutboxAttemptOp(
  client: ConnectedBusinessClient,
  id: string,
  now: Date,
  options?: { readonly errorCode?: string; readonly fence?: JmOutboxLeaseFence },
): Promise<boolean> {
  const fence = options?.fence
  return client.$transaction(async (tx) => {
    const realNow = new Date()
    const leaseWhere =
      fence === undefined
        ? leaseFree(realNow)
        : {
            leaseOwner: fence.owner,
            leaseToken: fence.token,
            leaseExpiresAt: { gt: realNow },
          }
    const where = { id, status: 'pending', ...leaseWhere }
    const row = await tx.jmHoldOutbox.findFirst({ where })
    if (row === null) return false
    const attempts = Number(row.attempts)
    const nextAttempts = attempts + 1
    const maxAttempts = Math.max(1, Number(row.maxAttempts))
    const dead = nextAttempts >= maxAttempts
    const changed = await tx.jmHoldOutbox.updateMany({
      where: { ...where, attempts },
      data: {
        attempts: nextAttempts,
        status: dead ? 'dead' : 'pending',
        nextAttemptAt: dead ? null : new Date(now.getTime() + backoffMs(attempts)),
        lastErrorCode: normalizeErrorCode(options?.errorCode),
        deadLetteredAt: dead ? now : null,
        updatedAt: now,
        leaseOwner: null,
        leaseToken: null,
        leaseExpiresAt: null,
      },
    })
    return changed.count === 1
  })
}

async function requeueOutboxOp(client: ConnectedBusinessClient, id: string, now: Date): Promise<boolean> {
  const changed = await client.jmHoldOutbox.updateMany({
    where: { id, status: 'dead' },
    data: {
      status: 'pending',
      attempts: 0,
      nextAttemptAt: null,
      lastErrorCode: null,
      deadLetteredAt: null,
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      completedAt: null,
      updatedAt: now,
    },
  })
  return changed.count === 1
}

// 只串行化任务素材的预留和提交，外部调用依靠已提交的租约互斥。
export async function lockTaskMedia(tx: BusinessTransaction, taskId: string): Promise<void> {
  await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`jm_task_media:${taskId}`})::bigint)::text)`
}

export function outboxStoreOperations(client: ConnectedBusinessClient) {
  return {
    async reserveTaskMediaRelease(taskId: string, entry: JmHoldOutboxRecord) {
      return client.$transaction(async (tx) => {
        await lockTaskMedia(tx, taskId)
        const key = {
          ...scopeFields(entry),
          holderId: entry.holderId,
          platformVersionId: entry.platformVersionId,
        }
        const busy = await tx.jmHoldOutbox.findFirst({
          where: { ...key, id: { not: entry.id }, status: 'pending', leaseOwner: mediaLeaseOwner },
        })
        if (busy) return null
        // 同步快照必须仍可领取，Worker 必须仍有原令牌。换成独立令牌后旧心跳和 finally 均失效。
        const now = new Date()
        const source =
          entry.leaseOwner === null
            ? leaseFree(now)
            : {
                leaseOwner: entry.leaseOwner,
                leaseToken: entry.leaseToken,
                leaseExpiresAt: { gt: now },
              }
        const lease = mediaLease()
        const claimed = await tx.jmHoldOutbox.updateMany({
          where: { ...key, id: entry.id, status: 'pending', ...source },
          data: lease,
        })
        if (!claimed.count) return null
        const referenced = await tx.jmTaskMedia.findFirst({ where: { ...key, taskId } })
        return { release: !referenced, owner: lease.leaseOwner, token: lease.leaseToken }
      })
    },
    pendingOutbox: (scope: JmScope) => pendingOutboxOp(client, scope),
    claimableOutbox: (now: Date, limit: number) => claimableOutboxOp(client, now, limit),
    claimOutboxLease: (id: string, owner: string, now: Date, expiresAt: Date) =>
      claimOutboxLeaseOp(client, id, owner, now, expiresAt),
    renewOutboxLease: (id: string, owner: string, now: Date, expiresAt: Date, token?: string | null) =>
      renewOutboxLeaseOp(client, id, owner, { now, expiresAt, token }),
    releaseOutboxLease: (id: string, owner: string, now: Date, token?: string | null) =>
      releaseOutboxLeaseOp(client, id, owner, now, token),
    markOutboxDone: (id: string, now: Date, options?: { readonly fence?: JmOutboxLeaseFence }) =>
      markOutboxDoneOp(client, id, now, options),
    markOutboxAttempt: (
      id: string,
      now: Date,
      options?: { readonly errorCode?: string; readonly fence?: JmOutboxLeaseFence },
    ) => markOutboxAttemptOp(client, id, now, options),
    requeueOutbox: (id: string, now?: Date) => requeueOutboxOp(client, id, now ?? new Date()),
  }
}

export async function insertReleaseOutbox(
  client: Pick<BusinessModels, 'jmHoldOutbox'>,
  input: {
    id: string
    scope: JmScope
    platformVersionId: string
    holderId: string
    lease?: ReturnType<typeof mediaLease>
    now: Date
  },
): Promise<void> {
  await client.jmHoldOutbox.create({
    data: {
      id: input.id,
      workspaceId: input.scope.workspaceId,
      ownerNamespace: input.scope.ownerNamespace,
      workbench: input.scope.workbench,
      platformVersionId: input.platformVersionId,
      holderId: input.holderId,
      ...input.lease,
      operation: 'release',
      status: 'pending',
      attempts: 0,
      createdAt: input.now,
      updatedAt: input.now,
      completedAt: null,
    },
  })
}
