import { randomUUID } from 'node:crypto'
import type { ConnectedBusinessClient } from '@optisensus/database'
import { toHoldOutboxRecord, type HoldOutboxRecord, type OutboxLeaseFence } from './asset-records.js'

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
  assetsClient: ConnectedBusinessClient,
  workspaceId: string,
  ownerNamespace: string,
): Promise<HoldOutboxRecord[]> {
  const rows = await assetsClient.assetHoldOutbox.findMany({
    where: { workspaceId, ownerNamespace, status: 'pending', ...leaseFree(new Date()) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toHoldOutboxRecord)
}

async function claimableOutboxOp(
  assetsClient: ConnectedBusinessClient,
  now: Date,
  limit: number,
): Promise<HoldOutboxRecord[]> {
  const rows = await assetsClient.assetHoldOutbox.findMany({
    where: { status: 'pending', AND: [leaseFree(now), dueWhere(now)] },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: limit,
  })
  return rows.map(toHoldOutboxRecord)
}

async function claimOutboxLeaseOp(
  assetsClient: ConnectedBusinessClient,
  outboxId: string,
  owner: string,
  now: Date,
  expiresAt: Date,
): Promise<HoldOutboxRecord | null> {
  const changed = await assetsClient.assetHoldOutbox.updateMany({
    where: { id: outboxId, status: 'pending', AND: [leaseFree(now), dueWhere(now)] },
    data: {
      leaseOwner: owner,
      leaseToken: randomUUID(),
      leaseExpiresAt: expiresAt,
      updatedAt: now,
    },
  })
  if (changed.count !== 1) return null
  const row = await assetsClient.assetHoldOutbox.findUnique({ where: { id: outboxId } })
  return row === null ? null : toHoldOutboxRecord(row)
}

async function renewOutboxLeaseOp(
  assetsClient: ConnectedBusinessClient,
  outboxId: string,
  owner: string,
  lease: { readonly now: Date; readonly expiresAt: Date; readonly token?: string | null | undefined },
): Promise<boolean> {
  const realNow = new Date()
  const changed = await assetsClient.assetHoldOutbox.updateMany({
    where: {
      id: outboxId,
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
  assetsClient: ConnectedBusinessClient,
  outboxId: string,
  owner: string,
  token?: string | null,
): Promise<void> {
  await assetsClient.assetHoldOutbox.updateMany({
    where: {
      id: outboxId,
      leaseOwner: owner,
      ...(token !== undefined ? { leaseToken: token } : {}),
    },
    data: {
      leaseOwner: null,
      leaseToken: null,
      leaseExpiresAt: null,
      updatedAt: new Date(),
    },
  })
}

async function markOutboxDoneOp(
  assetsClient: ConnectedBusinessClient,
  outboxId: string,
  options?: { readonly now?: Date; readonly fence?: OutboxLeaseFence },
): Promise<boolean> {
  const now = options?.now ?? new Date()
  const fence = options?.fence
  const leaseWhere =
    fence === undefined
      ? leaseFree(new Date())
      : {
          leaseOwner: fence.owner,
          leaseToken: fence.token,
          leaseExpiresAt: { gt: new Date() },
        }
  const changed = await assetsClient.assetHoldOutbox.updateMany({
    where: { id: outboxId, status: 'pending', ...leaseWhere },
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
  assetsClient: ConnectedBusinessClient,
  outboxId: string,
  options?: { readonly now?: Date; readonly errorCode?: string; readonly fence?: OutboxLeaseFence },
): Promise<boolean> {
  const now = options?.now ?? new Date()
  const fence = options?.fence
  return assetsClient.$transaction(async (tx) => {
    const realNow = new Date()
    const leaseWhere =
      fence === undefined
        ? leaseFree(realNow)
        : {
            leaseOwner: fence.owner,
            leaseToken: fence.token,
            leaseExpiresAt: { gt: realNow },
          }
    const where = { id: outboxId, status: 'pending', ...leaseWhere }
    const row = await tx.assetHoldOutbox.findFirst({ where })
    if (row === null) return false
    const attempts = Number(row.attempts)
    const nextAttempts = attempts + 1
    const maxAttempts = Math.max(1, Number(row.maxAttempts))
    const dead = nextAttempts >= maxAttempts
    const changed = await tx.assetHoldOutbox.updateMany({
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

async function requeueOutboxOp(
  assetsClient: ConnectedBusinessClient,
  outboxId: string,
  now: Date,
): Promise<boolean> {
  const changed = await assetsClient.assetHoldOutbox.updateMany({
    where: { id: outboxId, status: 'dead' },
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

export function outboxStoreOperations(assetsClient: ConnectedBusinessClient) {
  return {
    pendingOutbox: (workspaceId: string, ownerNamespace: string) =>
      pendingOutboxOp(assetsClient, workspaceId, ownerNamespace),
    claimableOutbox: (now: Date, limit: number) => claimableOutboxOp(assetsClient, now, limit),
    claimOutboxLease: (outboxId: string, owner: string, now: Date, expiresAt: Date) =>
      claimOutboxLeaseOp(assetsClient, outboxId, owner, now, expiresAt),
    renewOutboxLease: (outboxId: string, owner: string, now: Date, expiresAt: Date, token?: string | null) =>
      renewOutboxLeaseOp(assetsClient, outboxId, owner, { now, expiresAt, token }),
    releaseOutboxLease: (outboxId: string, owner: string, token?: string | null) =>
      releaseOutboxLeaseOp(assetsClient, outboxId, owner, token),
    markOutboxDone: (
      outboxId: string,
      options?: { readonly now?: Date; readonly fence?: OutboxLeaseFence },
    ) => markOutboxDoneOp(assetsClient, outboxId, options),
    markOutboxAttempt: (
      outboxId: string,
      options?: { readonly now?: Date; readonly errorCode?: string; readonly fence?: OutboxLeaseFence },
    ) => markOutboxAttemptOp(assetsClient, outboxId, options),
    requeueOutbox: (outboxId: string, now?: Date) =>
      requeueOutboxOp(assetsClient, outboxId, now ?? new Date()),
  }
}
