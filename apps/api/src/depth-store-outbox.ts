import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { toOutboxRecord, type Row } from './depth-store-records.js'
import type { DepthHoldOutboxRecord } from './depth-store-types.js'

// 有持有者时是租约期限，无持有者时是 Worker 失败后的最早重试时间。
// 扫描和条件认领必须使用同一个期限，防止旧候选绕过退避。
function claimable(now: Date): Row {
  return {
    workbench: 'ic',
    status: 'pending',
    OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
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
    where: claimable(now),
    orderBy: [{ updatedAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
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
  const leaseOwner = `worker:${owner}:${randomUUID()}`
  const current = new Date()
  if (expiresAt <= current) return null
  const changed = await client.depthHoldOutbox.updateMany({
    where: { id, ...claimable(now < current ? now : current) },
    data: { leaseOwner, leaseExpiresAt: expiresAt, updatedAt: current },
  })
  if (changed.count !== 1) return null
  const row = await client.depthHoldOutbox.findFirst({
    where: { id, workbench: 'ic', status: 'pending', leaseOwner, leaseExpiresAt: { gt: new Date() } },
  })
  if (row === null) return null
  const claimed = toOutboxRecord(row)
  // 结算和认领竞争同一行。认领成功后再核对已提交产物，避免重复补偿释放有效持有。
  const { workspaceId, ownerNamespace, platformVersionId, holderId } = claimed
  const referenced = await client.depthArtifact.findFirst({
    where: { workspaceId, ownerNamespace, platformVersionId, holderId },
    select: { id: true },
  })
  if (referenced) {
    await updateLease(client, id, leaseOwner, 'done')
    return null
  }
  return expiresAt.getTime() <= Date.now() ? null : claimed
}

const cleared = { leaseOwner: null, leaseExpiresAt: null }

type LeaseAction = 'release' | 'done' | 'attempt' | { readonly renewUntil: Date }

function leaseData(action: LeaseAction, now: Date, owner: string, attempts: number) {
  if (typeof action === 'object') return { leaseExpiresAt: action.renewUntil }
  if (action === 'done') return { ...cleared, status: 'done', completedAt: now }
  if (action === 'attempt') {
    // 结算内的首次补偿失败立即交给 Worker，此后的失败沿用通用队列退避。
    const delay = Math.min(60_000, 500 * 2 ** Math.min(20, attempts))
    return {
      leaseOwner: null,
      leaseExpiresAt: owner.startsWith('settle:') ? null : new Date(now.getTime() + delay),
      attempts: { increment: 1 },
    }
  }
  return cleared
}

export class DepthLeaseLost extends Error {}

function assertLeaseAtWrite(expiry: Date, action: LeaseAction) {
  // 条件写可能等待行锁。写入时原租约已经过期则回滚整个事务，包括产物和画布。
  const writtenAt = Date.now()
  if (
    expiry.getTime() <= writtenAt ||
    (typeof action === 'object' && action.renewUntil.getTime() <= writtenAt)
  ) {
    throw new DepthLeaseLost('深度持有补偿租约已过期')
  }
}

async function writeLease(tx: BusinessModels, id: string, leaseOwner: string, action: LeaseAction) {
  if (!leaseOwner) return false
  const where = { id, workbench: 'ic', status: 'pending', leaseOwner }
  const row = await tx.depthHoldOutbox.findFirst({ where, select: { leaseExpiresAt: true, attempts: true } })
  if (!row) return false
  const expiry = row.leaseExpiresAt
  const now = new Date()
  if (!(expiry instanceof Date) || expiry <= now) return false
  if (typeof action === 'object') {
    if (action.renewUntil <= now) return false
    if (action.renewUntil <= expiry) return true
  }
  // 同一凭证的并发心跳可以延长租期，不能让较早的续租覆盖较新的期限。
  const leaseExpiresAt = typeof action === 'object' ? { equals: expiry } : { gte: expiry }
  const changed = await tx.depthHoldOutbox.updateMany({
    where: { ...where, leaseExpiresAt: { ...leaseExpiresAt, gt: now } },
    data: { ...leaseData(action, now, leaseOwner, Number(row.attempts)), updatedAt: now },
  })
  if (changed.count !== 1) return false
  assertLeaseAtWrite(expiry, action)
  return true
}

async function updateLease(client: ConnectedBusinessClient, id: string, owner: string, action: LeaseAction) {
  try {
    return await client.$transaction((tx) => writeLease(tx, id, owner, action))
  } catch (error) {
    if (error instanceof DepthLeaseLost) return false
    throw error
  }
}

export function depthOutboxOperations(client: ConnectedBusinessClient) {
  return {
    createOutbox: (record: DepthHoldOutboxRecord) => createOutboxOp(client, record),
    claimableOutbox: (now: Date, limit: number) => claimableOutboxOp(client, now, limit),
    claimOutboxLease: (id: string, owner: string, now: Date, expiresAt: Date) =>
      claimOutboxLeaseOp(client, id, owner, now, expiresAt),
    renewOutboxLease: (id: string, owner: string, _now: Date, expiresAt: Date) =>
      updateLease(client, id, owner, { renewUntil: expiresAt }),
    releaseOutboxLease: (id: string, owner: string, _now: Date) => updateLease(client, id, owner, 'release'),
    markOutboxDone: (id: string, _now: Date, owner: string) => updateLease(client, id, owner, 'done'),
    markOutboxAttempt: (id: string, _now: Date, owner: string) => updateLease(client, id, owner, 'attempt'),
  }
}

export async function markOutboxDoneInTx(tx: BusinessModels, id: string, leaseOwner: string): Promise<void> {
  if (!(await writeLease(tx, id, leaseOwner, 'done')))
    throw new DepthLeaseLost('深度持有补偿记录未被当前结算持有')
}
