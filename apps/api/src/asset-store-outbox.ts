import type { ConnectedBusinessClient } from '@optisensus/database'
import { toHoldOutboxRecord, type HoldOutboxRecord } from './asset-records.js'

function leaseFree(now: Date): Record<string, unknown> {
  return {
    OR: [{ leaseOwner: null }, { leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
  }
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
    where: { status: 'pending', ...leaseFree(now) },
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
    where: { id: outboxId, status: 'pending', ...leaseFree(now) },
    data: { leaseOwner: owner, leaseExpiresAt: expiresAt, updatedAt: now },
  })
  if (changed.count !== 1) return null
  const row = await assetsClient.assetHoldOutbox.findUnique({ where: { id: outboxId } })
  return row === null ? null : toHoldOutboxRecord(row)
}

async function renewOutboxLeaseOp(
  assetsClient: ConnectedBusinessClient,
  outboxId: string,
  owner: string,
  now: Date,
  expiresAt: Date,
): Promise<boolean> {
  const changed = await assetsClient.assetHoldOutbox.updateMany({
    where: { id: outboxId, status: 'pending', leaseOwner: owner },
    data: { leaseExpiresAt: expiresAt, updatedAt: now },
  })
  return changed.count === 1
}

async function releaseOutboxLeaseOp(
  assetsClient: ConnectedBusinessClient,
  outboxId: string,
  owner: string,
): Promise<void> {
  await assetsClient.assetHoldOutbox.updateMany({
    where: { id: outboxId, leaseOwner: owner },
    data: { leaseOwner: null, leaseExpiresAt: null, updatedAt: new Date() },
  })
}

async function markOutboxDoneOp(assetsClient: ConnectedBusinessClient, outboxId: string): Promise<void> {
  const now = new Date()
  await assetsClient.assetHoldOutbox.updateMany({
    where: { id: outboxId, status: 'pending' },
    data: {
      status: 'done',
      completedAt: now,
      updatedAt: now,
      leaseOwner: null,
      leaseExpiresAt: null,
    },
  })
}

async function markOutboxAttemptOp(assetsClient: ConnectedBusinessClient, outboxId: string): Promise<void> {
  const now = new Date()
  await assetsClient.assetHoldOutbox.updateMany({
    where: { id: outboxId, status: 'pending' },
    data: {
      attempts: { increment: 1 },
      updatedAt: now,
      leaseOwner: null,
      leaseExpiresAt: null,
    },
  })
}

export function outboxStoreOperations(assetsClient: ConnectedBusinessClient) {
  return {
    pendingOutbox: (workspaceId: string, ownerNamespace: string) =>
      pendingOutboxOp(assetsClient, workspaceId, ownerNamespace),
    claimableOutbox: (now: Date, limit: number) => claimableOutboxOp(assetsClient, now, limit),
    claimOutboxLease: (outboxId: string, owner: string, now: Date, expiresAt: Date) =>
      claimOutboxLeaseOp(assetsClient, outboxId, owner, now, expiresAt),
    renewOutboxLease: (outboxId: string, owner: string, now: Date, expiresAt: Date) =>
      renewOutboxLeaseOp(assetsClient, outboxId, owner, now, expiresAt),
    releaseOutboxLease: (outboxId: string, owner: string) =>
      releaseOutboxLeaseOp(assetsClient, outboxId, owner),
    markOutboxDone: (outboxId: string) => markOutboxDoneOp(assetsClient, outboxId),
    markOutboxAttempt: (outboxId: string) => markOutboxAttemptOp(assetsClient, outboxId),
  }
}
