import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import type {
  HypitLedger,
  MediaKey,
  MediaOrder,
  MediaRun,
  Progress,
  Lease,
  BudgetUnit,
} from './canvas-assistant/hypit-ledger.js'
import { checkOrder, ensure, mediaId, validateProgress } from './hypit-media-record.js'
import { advanceProgress } from './hypit-media-transition.js'
import { hypitBlocker } from './hypit-execution-policy.js'
import { lockedBudget } from './budget-lifecycle.js'
import { TaskError } from './task-policy.js'
import { applyHypitBudget, loadHypitUnits, reserveHypitBudget } from './budget-hypit.js'

type Tx = BusinessTransaction
type RecordKey = ReturnType<typeof mediaId>
type Claim = Awaited<ReturnType<HypitLedger['claim']>>
type State = Parameters<HypitLedger['save']>[2]
const leaseMs = 90000
// 对齐 MP-002 默认临时保留期。过期后仍保留原决策防止再次受理。
const lifetimeMs = 24 * 60 * 60 * 1000

async function databaseNow(tx: Tx) {
  const [clock] = await tx.$queryRaw<{ instant: Date }[]>`SELECT clock_timestamp() AS instant`
  ensure(clock?.instant instanceof Date)
  return clock.instant
}

function verifyMeasured(units: unknown, progress: Progress) {
  ensure(
    Array.isArray(units) &&
      units.every((unit): unit is BudgetUnit => unit === 'provider_fee_micros' || unit === 'compute_ms'),
  )
  for (const job of progress.jobs) {
    const usage = job.usage
    if (usage?.state === 'settled') ensure(units.every((unit) => usage.measured?.[unit] !== undefined))
  }
}

function readRun(row: Record<string, unknown>, expected: RecordKey): MediaRun {
  const order = row.request as MediaOrder
  const progress = row.progress as Progress
  const { state } = row
  ensure(isDeepStrictEqual(checkOrder(order), expected))
  ensure(state === 'running' || state === 'succeeded' || state === 'failed')
  validateProgress(progress, order)
  verifyMeasured(row.requiredUnits, progress)
  return { order, progress, state }
}

function renew(now: Date) {
  return { leaseToken: randomUUID(), leaseUntil: new Date(now.getTime() + leaseMs) }
}

async function claimExisting(
  tx: Tx,
  where: RecordKey,
  request: MediaOrder,
  row: Record<string, unknown>,
): Promise<Claim> {
  if (!isDeepStrictEqual(row.request, request)) return { kind: 'conflict' }
  const now = await databaseNow(tx)
  if (!(row.expiresAt instanceof Date) || row.expiresAt <= now) return { kind: 'blocked' }
  const run = readRun(row, where)
  if (run.state !== 'running') return { kind: 'done', run }
  if (row.leaseUntil instanceof Date && row.leaseUntil > now) return { kind: 'busy' }
  const { id, ...key } = where
  const requiredUnits = await loadHypitUnits(tx, id, request)
  ensure(isDeepStrictEqual(row.requiredUnits, requiredUnits))
  const lock = renew(now)
  const result = await tx.hypitMediaRun.updateMany({
    where: {
      ...where,
      state: 'running',
      expiresAt: { gt: now },
      OR: [{ leaseToken: null }, { leaseUntil: { lte: now } }],
    },
    data: lock,
  })
  ensure(result.count === 1)
  return { kind: 'leased', lease: { key, fence: lock.leaseToken }, progress: run.progress, requiredUnits }
}

async function claim(tx: Tx, where: RecordKey, request: MediaOrder): Promise<Claim> {
  const row = await tx.hypitMediaRun.findFirst({ where })
  if (row) return claimExisting(tx, where, request, row)
  const { id, ...key } = where
  const now = await databaseNow(tx)
  const requiredUnits = await reserveHypitBudget(tx, id, request, now)
  const progress: Progress = { jobs: [], pages: [] }
  const lock = renew(now)
  const expiresAt = new Date(now.getTime() + lifetimeMs)
  await tx.hypitMediaRun.create({
    data: {
      ...where,
      request,
      progress,
      requiredUnits,
      ...lock,
      state: 'running',
      createdAt: now,
      expiresAt,
    },
  })
  return { kind: 'leased', lease: { key, fence: lock.leaseToken }, progress, requiredUnits }
}

async function bindExecutions(tx: Tx, runId: string, previous: Progress, progress: Progress) {
  for (const [ordinal, step] of progress.jobs.entries()) {
    const old = previous.jobs[ordinal]
    if (!step.executionId) continue
    if (!old?.executionId) {
      await tx.hypitMediaReceipt.create({
        data: { id: step.executionId, runId, ordinal, usageId: step.usageId ?? null },
      })
    } else if (!old.usageId && step.usageId) {
      const update = await tx.hypitMediaReceipt.updateMany({
        where: { id: step.executionId, runId, ordinal, usageId: null },
        data: { usageId: step.usageId },
      })
      ensure(update.count === 1)
    }
  }
}

async function checkpoint(tx: Tx, key: RecordKey, fence: string, progress: Progress, state: State) {
  const now = await databaseNow(tx)
  const live = {
    ...key,
    state: 'running',
    leaseToken: fence,
    leaseUntil: { gt: now },
    expiresAt: { gt: now },
  }
  const row = await tx.hypitMediaRun.findFirst({ where: live })
  ensure(row)
  const run = readRun(row, key)
  advanceProgress(run.order, run.progress, progress, state)
  verifyMeasured(row.requiredUnits, progress)
  const terminal = state === 'succeeded' || state === 'failed'
  await bindExecutions(tx, key.id, run.progress, progress)
  await applyHypitBudget(tx, key.id, run.order, run.progress, progress, terminal, now)
  const commitTime = await databaseNow(tx)
  const data = {
    state: terminal ? state : 'running',
    progress,
    leaseToken: state === 'running' ? fence : null,
    leaseUntil: state === 'running' ? new Date(commitTime.getTime() + leaseMs) : null,
  }
  const result = await tx.hypitMediaRun.updateMany({
    where: { ...live, leaseUntil: { gt: commitTime }, expiresAt: { gt: commitTime } },
    data,
  })
  ensure(result.count === 1)
}

export function hypitMediaLedger(client: ConnectedBusinessClient): HypitLedger {
  return {
    async claim(input: MediaOrder) {
      if (hypitBlocker()) return { kind: 'blocked' }
      const request = structuredClone(input)
      const where = checkOrder(request)
      try {
        return await lockedBudget(client, where.id, (tx) => claim(tx, where, request))
      } catch (error) {
        if (error instanceof TaskError) return { kind: 'blocked' }
        throw error
      }
    },
    async save({ key, fence }: Lease, input: Progress, state: State) {
      ensure(typeof fence === 'string' && /^[a-f0-9-]{36}$/u.test(fence))
      const where = mediaId(key)
      const progress = structuredClone(input)
      await lockedBudget(client, where.id, (tx) => checkpoint(tx, where, fence, progress, state))
    },
    async read(key: MediaKey) {
      if (hypitBlocker() || key.workbench !== 'ic' || !/^media-[a-f0-9]{64}$/u.test(key.jobId)) return null
      const where = mediaId(key)
      return client.$transaction(async (tx) => {
        const now = await databaseNow(tx)
        const row = await tx.hypitMediaRun.findFirst({ where: { ...where, expiresAt: { gt: now } } })
        return row ? readRun(row, where) : null
      })
    },
  }
}
