import { randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import { startLeaseHeartbeat } from './worker-lease-heartbeat.js'
import type { BatchLease, CreationBatchRecord } from './books/creation-batch-types.js'
import { BookError } from './books/errors.js'
import { guardedCreationRuntime } from './book-creation-effects.js'
import { findBatchOrThrow, batchRunning, mutateBatch, type BatchContext } from './book-creation-batch-sync.js'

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

function fencedBase(base: Base, leaseToken: string, isLost: () => boolean): Base {
  const batchFence = { batchId: base.batchId, token: leaseToken }
  const { store } = base
  function writeScope(scope: Parameters<typeof store.updateBatch>[0]) {
    if (isLost()) throw batchRunning()
    return { ...scope, batchFence }
  }
  return {
    ...base,
    leaseToken,
    store: {
      ...store,
      saveStudio: async (scope, ...args) => store.saveStudio(writeScope(scope), ...args),
      createRun: async (scope, input) => store.createRun(writeScope(scope), input),
      updateRun: async (scope, ...args) => store.updateRun(writeScope(scope), ...args),
      updateBatch: async (scope, ...args) => store.updateBatch(writeScope(scope), ...args),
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
  let lost = false
  const fenced = fencedBase(base, token, () => lost)
  const check = async () => {
    if (lost) throw batchRunning()
    await findBatchOrThrow(fenced, batch.id)
    if (lost) throw batchRunning()
  }
  const owner = { ...fenced, runtime: guardedCreationRuntime(base.runtime, check) }
  const stop = startLeaseHeartbeat({
    leaseMs: LEASE_MS,
    onLost: () => {
      lost = true
    },
    renew: async () => {
      await mutateBatch(owner, batch.id, (items) => items, { lease: freshLease(token) })
      return true
    },
  })
  const release = () =>
    mutateBatch(
      fencedBase(base, token, () => false),
      batch.id,
      (items) => items,
      { lease: null },
    )
  try {
    await execute(owner)
    if (lost) throw batchRunning()
  } catch (error) {
    stop()
    await release().catch(() => undefined)
    throw error
  }
  stop()
  await release()
}
