import type { BusinessTransaction } from '@optisensus/database'
import { isDeepStrictEqual } from 'node:util'
import { canReserve, consumeReserved, incrementReserved } from './budget-access.js'
import {
  budgetOps,
  hasBudgetAccounts,
  releaseEntry,
  reservationAccounts,
  reservationRows,
} from './budget-lifecycle.js'
import { LedgerAbort, toReservation, type BudgetReservationRecord } from './budget-records.js'
import { assertReservationsInScope } from './budget-scope.js'
import type { BudgetUnit, MediaOrder, Progress, Step } from './canvas-assistant/hypit-ledger.js'
import { confirmedRule } from './task-budget-call-policy.js'
import { TaskError } from './task-policy.js'

function taskId(id: string, index: number) {
  return `hypit:${id}:${index}`
}

function slots(order: MediaOrder) {
  if (!Number.isInteger(order.maxJobs) || order.maxJobs < 1 || order.maxJobs > 400)
    throw new TaskError('BUDGET_CONFLICT', '媒体任务预留数量无效')
  return Array.from({ length: order.maxJobs }, (_, i) => i)
}

function mediaUnit(unit: string): BudgetUnit {
  if (unit === 'compute_ms' || unit === 'provider_fee_micros') return unit
  throw new TaskError('PRICING_RULE_MISSING', '媒体定价含不支持的用量单位')
}

// 仅由决策账本在首次创建时调用。序号对应 jobs 的追加位置，本机渲染页不占名额。
export async function reserveHypitBudget(
  tx: BusinessTransaction,
  id: string,
  order: MediaOrder,
  now: Date,
): Promise<BudgetUnit[]> {
  const indexes = slots(order)
  if (!(await hasBudgetAccounts(tx, order))) return []
  const request = {
    taskKind: 'hypit_media',
    operation: order.action === 'tiles' ? 'media.frame' : 'media.trim',
  }
  const input = { scope: order, userId: order.userId, taskId: taskId(id, 0), request, now }
  const rule = await confirmedRule(tx, input)
  const units = rule.terms.map((term) => mediaUnit(term.unit))
  const terms = await reservationAccounts(tx, input, rule)
  const totals = terms.map(({ account, term }) => {
    const amount = term.estimateAmount * indexes.length
    if (!Number.isSafeInteger(amount) || !canReserve(account, amount))
      throw new TaskError('BUDGET_EXCEEDED', '媒体批次预留超过可用预算')
    return { account, amount }
  })
  const rows = indexes.flatMap((index) =>
    terms.map(({ account, term }) =>
      reservationRows({ ...input, taskId: taskId(id, index) }, rule, term, account.id),
    ),
  )
  await tx.budgetReservation.createMany({ data: rows.map((r) => r.reservation) })
  await tx.ledgerEntry.createMany({ data: rows.map((r) => r.ledger) })
  for (const { account, amount } of totals) await incrementReserved(tx, account, amount, now)
  return units
}

function missing(): never {
  throw new TaskError('RESERVATION_NOT_FOUND', '媒体任务预算预留缺失或不匹配')
}

async function records(tx: BusinessTransaction, order: MediaOrder, ids: string[]) {
  const rows = await tx.budgetReservation.findMany({
    where: { taskId: { in: ids } },
    orderBy: { unit: 'asc' },
  })
  if (!rows.length && !(await hasBudgetAccounts(tx, order))) return []
  const reservations = rows.map(toReservation)
  assertReservationsInScope(reservations, order)
  const rule = reservations[0]?.pricingRuleId
  if (reservations.some((r) => r.userId !== order.userId || r.pricingRuleId !== rule)) return missing()
  const units = new Set(reservations.map((r) => mediaUnit(r.unit)))
  if (!units.size || units.size * ids.length !== reservations.length) return missing()
  return reservations
}

export async function loadHypitUnits(
  tx: BusinessTransaction,
  id: string,
  order: MediaOrder,
): Promise<BudgetUnit[]> {
  const rows = await records(
    tx,
    order,
    slots(order).map((i) => taskId(id, i)),
  )
  return [...new Set(rows.map((row) => mediaUnit(row.unit)))]
}

async function releaseUnused(tx: BusinessTransaction, rows: BudgetReservationRecord[], now: Date) {
  const pending = rows.filter((r) => r.status === 'reserved')
  if (rows.some((r) => r.status === 'settled')) return missing()
  if (!pending.length) return
  const reason = 'hypit_unused'
  const changed = await tx.budgetReservation.updateMany({
    where: { id: { in: pending.map((r) => r.id) }, status: 'reserved', executionId: null, usageId: null },
    data: {
      status: 'released',
      releaseReason: reason,
      releasedAt: now,
      updatedAt: now,
      version: { increment: 1 },
    },
  })
  if (changed.count !== pending.length) throw new TaskError('BUDGET_CONFLICT', '媒体任务释放冲突')
  await tx.ledgerEntry.createMany({ data: pending.map((r) => releaseEntry(r, reason, now)) })
  // records 按计价单位排序，沿用普通预留的账户锁顺序。
  const totals = new Map<string, BudgetReservationRecord>()
  for (const row of pending) {
    const previous = totals.get(row.accountId)
    totals.set(row.accountId, {
      ...row,
      estimatedAmount: (previous?.estimatedAmount ?? 0) + row.estimatedAmount,
    })
  }
  for (const total of totals.values()) await consumeReserved(tx, total, now)
}

function released(step: Step) {
  return (
    (step.status === 'failed' || step.status === 'cancelled') &&
    step.executionId &&
    step.usageId &&
    step.usage?.state === 'released' &&
    step.usage.quantity === 0
  )
}

function receipt(step: Step) {
  const { executionId, usageId, usage, status } = step
  if (
    status !== 'succeeded' ||
    !executionId ||
    !usageId ||
    usage?.state !== 'settled' ||
    usage.quantity !== 1 ||
    !usage.measured
  )
    return
  return { executionId, usageId, measured: usage.measured }
}

async function settle(tx: BusinessTransaction, order: MediaOrder, key: string, step: Step, now: Date) {
  const usage = receipt(step)
  if (!usage) return
  const { executionId, usageId, measured } = usage
  const rows = await records(tx, order, [key])
  if (!rows.length) return
  if (rows.some((row) => measured[mediaUnit(row.unit)] === undefined)) return
  if (
    rows.some(
      (row) =>
        row.status === 'settled' &&
        (row.executionId !== executionId ||
          row.usageId !== usageId ||
          row.measuredQuantity !== measured[mediaUnit(row.unit)]),
    )
  )
    throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '媒体实耗回执冲突')
  try {
    const result = await budgetOps(tx).settleBudget(key, {
      scope: order,
      executionId,
      usageId,
      measured,
      now,
    })
    if (result.kind === 'review' || result.kind === 'skipped')
      throw new TaskError('BUDGET_CONFLICT', '媒体用量无法结算')
  } catch (error) {
    if (error instanceof LedgerAbort && error.reason === 'budget_exceeded_on_settlement')
      throw new TaskError('BUDGET_EXCEEDED', '媒体实耗超过预算')
    throw error
  }
}

function rejected(next: Progress, index: number, terminal: boolean) {
  return (
    terminal &&
    next.failure === 'media_submit_rejected' &&
    index === next.jobs.length - 1 &&
    !next.jobs[index]?.executionId
  )
}

type ProgressChange = [previous: Progress, next: Progress, terminal: boolean, now: Date]

function changes(id: string, order: MediaOrder, previous: Progress, next: Progress, terminal: boolean) {
  if (next.jobs.length > order.maxJobs || next.jobs.length < previous.jobs.length) return missing()
  const unused = terminal
    ? slots(order)
        .slice(next.jobs.length)
        .map((i) => taskId(id, i))
    : []
  const charges = new Map<string, Step>()
  next.jobs.forEach((step, i) => {
    const key = taskId(id, i)
    // 仅明确拒单可在未取号时释放。其他未知执行即使终止也保留预留。
    if (rejected(next, i, terminal)) {
      unused.push(key)
      return
    }
    if (!step.usage || isDeepStrictEqual(previous.jobs[i]?.usage, step.usage)) return
    if (released(step)) unused.push(key)
    else charges.set(key, step)
  })
  return { unused, charges }
}

export async function applyHypitBudget(
  tx: BusinessTransaction,
  id: string,
  order: MediaOrder,
  ...[previous, next, terminal, now]: ProgressChange
): Promise<void> {
  const { unused, charges } = changes(id, order, previous, next, terminal)
  if (unused.length) await releaseUnused(tx, await records(tx, order, unused), now)
  for (const [key, step] of charges) await settle(tx, order, key, step, now)
}
