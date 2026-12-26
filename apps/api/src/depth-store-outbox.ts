import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { toOutboxRecord, type Row } from './depth-store-records.js'
import type { DepthHoldOutboxRecord } from './depth-store-types.js'

function leaseFree(now: Date): Row {
  return {
    OR: [{ leaseOwner: null }, { leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
  }
}

async function createOutboxOp(client: ConnectedBusinessClient, record: DepthHoldOutboxRecord): Promise<void> {
  await client.depthHoldOutbox.create({
    data: {
      id: record.id,
      workspaceId: record.workspaceId,
      ownerNamespace: record.ownerNamespace,
      workbench: record.workbench,
      platformVersionId: record.platformVersionId,
      holderId: record.holderId,
      operation: record.operation,
      status: record.status,
      attempts: record.attempts,
      leaseOwner: record.leaseOwner,
      leaseExpiresAt: record.leaseExpiresAt === null ? null : new Date(record.leaseExpiresAt),
      createdAt: new Date(record.createdAt),
      updatedAt: new Date(record.updatedAt),
      completedAt: record.completedAt === null ? null : new Date(record.completedAt),
    },
  })
}

async function claimableOutboxOp(
  client: ConnectedBusinessClient,
  now: Date,
  limit: number,
): Promise<DepthHoldOutboxRecord[]> {
  const rows = (await client.depthHoldOutbox.findMany({
    where: { workbench: 'ic', status: 'pending', ...leaseFree(now) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: limit,
  })) as Row[]
  return rows.map(toOutboxRecord)
}

async function claimOutboxLeaseOp(
  client: ConnectedBusinessClient,
  id: string,
  owner: string,
  now: Date,
  expiresAt: Date,
): Promise<DepthHoldOutboxRecord | null> {
  const changed = await client.depthHoldOutbox.updateMany({
    where: { id, workbench: 'ic', status: 'pending', ...leaseFree(now) },
    data: { leaseOwner: owner, leaseExpiresAt: expiresAt, updatedAt: now },
  })
  if (changed.count !== 1) return null
  const row = (await client.depthHoldOutbox.findUnique({ where: { id } })) as Row | null
  return row === null ? null : toOutboxRecord(row)
}

async function renewOutboxLeaseOp(
  client: ConnectedBusinessClient,
  id: string,
  owner: string,
  now: Date,
  expiresAt: Date,
): Promise<boolean> {
  const changed = await client.depthHoldOutbox.updateMany({
    where: { id, workbench: 'ic', status: 'pending', leaseOwner: owner },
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
  await client.depthHoldOutbox.updateMany({
    where: { id, leaseOwner: owner },
    data: { leaseOwner: null, leaseExpiresAt: null, updatedAt: now },
  })
}

async function markOutboxDoneOp(client: ConnectedBusinessClient, id: string, now: Date): Promise<void> {
  await client.depthHoldOutbox.updateMany({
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
  await client.depthHoldOutbox.updateMany({
    where: { id, status: 'pending' },
    data: {
      attempts: { increment: 1 },
      updatedAt: now,
      leaseOwner: null,
      leaseExpiresAt: null,
    },
  })
}

export function depthOutboxOperations(client: ConnectedBusinessClient) {
  return {
    createOutbox: (record: DepthHoldOutboxRecord) => createOutboxOp(client, record),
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

export async function markOutboxDoneInTx(
  tx: BusinessModels,
  id: string,
  leaseOwner: string,
  now: Date,
): Promise<void> {
  const changed = await tx.depthHoldOutbox.updateMany({
    where: { id, status: 'pending', leaseOwner },
    data: {
      status: 'done',
      completedAt: now,
      updatedAt: now,
      leaseOwner: null,
      leaseExpiresAt: null,
    },
  })
  if (changed.count !== 1) throw new Error('深度持有补偿记录未被当前结算持有')
}
