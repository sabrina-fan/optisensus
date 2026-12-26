import { randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import { startLeaseHeartbeat } from './worker-lease-heartbeat.js'
import type { BatchLease, CreationBatchRecord } from './books/creation-batch-types.js'
import { BookError } from './books/errors.js'
import { batchRunning, mutateBatch, type BatchContext } from './book-creation-batch-sync.js'

type Base = BatchContext & { batchId: string }
const LEASE_MS = 30_000

export function batchOwned(batch: CreationBatchRecord): boolean {
  const lease = batch.summary.lease
  if (!lease || lease.expiresAt <= Date.now()) return false
  if (lease.hostname !== hostname()) return true
  try {
    process.kill(lease.pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

function freshLease(token: string): BatchLease {
  return { token, hostname: hostname(), pid: process.pid, expiresAt: Date.now() + LEASE_MS }
}

function fencedBase(base: Base, leaseToken: string): Base {
  const batchFence = { batchId: base.batchId, token: leaseToken }
  const { store } = base
  return {
    ...base,
    leaseToken,
    store: {
      ...store,
      saveStudio: (scope, ...args) => store.saveStudio({ ...scope, batchFence }, ...args),
      createRun: (scope, input) => store.createRun({ ...scope, batchFence }, input),
      updateRun: (scope, ...args) => store.updateRun({ ...scope, batchFence }, ...args),
      updateBatch: (scope, ...args) => store.updateBatch({ ...scope, batchFence }, ...args),
    },
  }
}

async function claim(base: Base, batch: CreationBatchRecord, token: string) {
  if (batchOwned(batch)) return false
  try {
    // 竞争失败后不能改用新版本领取，否则一次并发补交会在前次失败后再次执行。
    await mutateBatch(base, batch.id, (items) => items, {
      expectedVersion: batch.version,
      lease: freshLease(token),
    })
    return true
  } catch (error) {
    if (error instanceof BookError && error.code === 'BOOK_CREATION_BATCH_RUNNING') return false
    throw error
  }
}

export async function withBatchLease(
  base: Base,
  batch: CreationBatchRecord,
  retry: boolean,
  execute: (owner: Base) => Promise<void>,
): Promise<void> {
  const token = randomUUID()
  if (!(await claim(base, batch, token))) {
    if (retry) throw batchRunning()
    return
  }
  const owner = fencedBase(base, token)
  const stop = startLeaseHeartbeat({
    leaseMs: LEASE_MS,
    renew: async () => {
      await mutateBatch(owner, batch.id, (items) => items, { lease: freshLease(token) })
      return true
    },
  })
  try {
    await execute(owner)
  } finally {
    stop()
    await mutateBatch(owner, batch.id, (items) => items, { lease: null })
  }
}
