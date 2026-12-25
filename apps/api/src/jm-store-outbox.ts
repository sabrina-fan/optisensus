import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { toJmHoldOutboxRecord } from './jm-store-records.js'
import type { JmScope } from './jm-store-types.js'
import type { JmHoldOutboxRecord } from './jm/types.js'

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
    where: { status: 'pending', ...leaseFree(now) },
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
  const changed = await client.jmHoldOutbox.updateMany({
    where: { id, status: 'pending', ...leaseFree(now) },
    data: { leaseOwner: owner, leaseExpiresAt: expiresAt, updatedAt: now },
  })
  if (changed.count !== 1) return null
  const row = await client.jmHoldOutbox.findUnique({ where: { id } })
  return row === null ? null : toJmHoldOutboxRecord(row)
}

async function renewOutboxLeaseOp(
  client: ConnectedBusinessClient,
  id: string,
  owner: string,
  now: Date,
  expiresAt: Date,
): Promise<boolean> {
  const changed = await client.jmHoldOutbox.updateMany({
    where: { id, status: 'pending', leaseOwner: owner },
    data: { leaseExpiresAt: expiresAt, updatedAt: now },
  })
  return changed.count === 1
}

async function releaseOutboxLeaseOp(
  client: ConnectedBusinessClient,
  id: string,
  owner: string,
  now: Date,
): Promise<void> {
  await client.jmHoldOutbox.updateMany({
    where: { id, leaseOwner: owner },
    data: { leaseOwner: null, leaseExpiresAt: null, updatedAt: now },
  })
}

async function markOutboxDoneOp(client: ConnectedBusinessClient, id: string, now: Date): Promise<void> {
  await client.jmHoldOutbox.updateMany({
    where: { id, status: 'pending' },
    data: {
      status: 'done',
      completedAt: now,
      updatedAt: now,
      leaseOwner: null,
      leaseExpiresAt: null,
    },
  })
}

async function markOutboxAttemptOp(client: ConnectedBusinessClient, id: string, now: Date): Promise<void> {
  await client.jmHoldOutbox.updateMany({
    where: { id, status: 'pending' },
    data: {
      attempts: { increment: 1 },
      updatedAt: now,
      leaseOwner: null,
      leaseExpiresAt: null,
    },
  })
}

export function outboxStoreOperations(client: ConnectedBusinessClient) {
  return {
    pendingOutbox: (scope: JmScope) => pendingOutboxOp(client, scope),
    claimableOutbox: (now: Date, limit: number) => claimableOutboxOp(client, now, limit),
    claimOutboxLease: (id: string, owner: string, now: Date, expiresAt: Date) =>
      claimOutboxLeaseOp(client, id, owner, now, expiresAt),
    renewOutboxLease: (id: string, owner: string, now: Date, expiresAt: Date) =>
      renewOutboxLeaseOp(client, id, owner, now, expiresAt),
    releaseOutboxLease: (id: string, owner: string, now: Date) =>
      releaseOutboxLeaseOp(client, id, owner, now),
    markOutboxDone: (id: string, now: Date) => markOutboxDoneOp(client, id, now),
    markOutboxAttempt: (id: string, now: Date) => markOutboxAttemptOp(client, id, now),
  }
}

export async function insertReleaseOutbox(
  client: Pick<BusinessModels, 'jmHoldOutbox'>,
  input: {
    id: string
    scope: JmScope
    platformVersionId: string
    holderId: string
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
      operation: 'release',
      status: 'pending',
      attempts: 0,
      createdAt: input.now,
      updatedAt: input.now,
      completedAt: null,
    },
  })
}
