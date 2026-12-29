import { FEE_UNIT, reservationCny } from './budget-cny.js'
import { LedgerAbort, type BudgetReservationRecord, type SettleBudgetResult } from './budget-records.js'
import type { UsageDetail } from './mp-003-client-support.js'
import type { TaskRecord, TaskScope } from './task-records.js'
import type { TaskRuntime } from './task-service-shared.js'
import type { TaskTx } from './task-store.js'
import { isTerminalConflictFrozen } from './task-terminal-guard.js'

function reservationEventView(reservation: BudgetReservationRecord): Record<string, unknown> {
  return {
    reservationId: reservation.id,
    userId: reservation.userId,
    model: reservation.model,
    unit: reservation.unit,
    status: reservation.status,
    estimatedAmount: reservation.estimatedAmount,
    ...reservationCny(reservation),
    measuredQuantity: reservation.measuredQuantity,
    settledAmount: reservation.settledAmount,
    reversedAmount: reservation.reversedAmount,
    multiplierNumerator: reservation.multiplierNumerator,
    multiplierDenominator: reservation.multiplierDenominator,
  }
}

export async function releaseBudgetInTx(
  tx: TaskTx,
  scope: TaskScope,
  taskId: string,
  reason: string,
  now: Date,
): Promise<void> {
  const released = await tx.releaseBudget(taskId, reason, now)
  if (released.length === 0) return
  await tx.insertEvent(
    scope,
    taskId,
    'task.budget_released',
    { reason, reservations: released.map(reservationEventView) },
    now,
  )
}

function measuredMapOf(detail: UsageDetail): Readonly<Record<string, number>> {
  const measured: Record<string, number> = {}
  for (const total of detail.totals) {
    if (total.unit === FEE_UNIT && total.unknownCount > 0) continue
    if (typeof total.measured === 'number') measured[total.unit] = total.measured
  }
  return measured
}

function eventMatches(
  event: { readonly type: string; readonly payload: unknown },
  type: string,
  reason?: string,
): boolean {
  if (event.type !== type) return false
  if (reason === undefined) return true
  const payload = event.payload as { reason?: unknown } | null
  return typeof payload === 'object' && payload !== null && payload.reason === reason
}

type SettlementDecision =
  | { readonly kind: 'review'; readonly reason: string }
  | { readonly kind: 'measured'; readonly usage: MeasuredUsage }
  | { readonly kind: 'already_settled' }

async function appendSettlementEvent(
  tx: TaskTx,
  runtime: TaskRuntime,
  task: TaskRecord,
  result: SettleBudgetResult,
  now: Date,
): Promise<void> {
  if (result.kind === 'skipped') return
  const reference = { executionId: task.executionId, usageId: task.usageId }
  if (result.kind === 'review') {
    await tx.markBudgetReview({
      taskId: task.id,
      scope: runtime.scope,
      reason: result.reason,
      ...reference,
      now,
    })
    const active = await tx.listReservations(task.id)
    if (!active.some((entry) => entry.status === 'reserved')) return
    const type = 'task.budget_review_required'
    const events = await tx.listEvents(runtime.scope, task.id, 0)
    if (events.some((event) => eventMatches(event, type, result.reason))) return
    await tx.insertEvent(runtime.scope, task.id, type, { ...reference, reason: result.reason }, now)
    return
  }
  const reservations = result.kind === 'settled' ? result.reservations : await tx.listReservations(task.id)
  if (!reservations.every((entry) => entry.status === 'settled')) return
  await tx.insertEvent(
    runtime.scope,
    task.id,
    'task.budget_settled',
    { ...reference, reservations: reservations.map(reservationEventView) },
    now,
  )
}

function usageValueOf(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function leaseHeldByRuntime(task: TaskRecord, runtime: TaskRuntime): boolean {
  if (runtime.lease === undefined) return true
  return (
    task.leaseOwner === runtime.lease.owner &&
    task.leaseToken === runtime.lease.token &&
    task.leaseExpiresAt !== null &&
    task.leaseExpiresAt.getTime() > Date.now()
  )
}

async function freshSucceededTask(
  runtime: TaskRuntime,
  task: TaskRecord,
  store: Pick<TaskTx, 'findTask'> = runtime.store,
): Promise<TaskRecord | null> {
  const current = await store.findTask(runtime.scope, task.id)
  if (current === null || current.status !== 'succeeded') return null
  if (!leaseHeldByRuntime(current, runtime)) return null
  return current
}

type MeasuredUsage = {
  readonly executionId: string
  readonly usageId: string
  readonly measured: Readonly<Record<string, number>>
}

async function loadMeasuredUsage(runtime: TaskRuntime, task: TaskRecord): Promise<SettlementDecision> {
  const usageId = usageValueOf(task.usageId)
  const executionId = usageValueOf(task.executionId)
  if (usageId === null || executionId === null) {
    return { kind: 'review', reason: 'usage_reference_missing' }
  }
  const outcome = await runtime.gateway.usageDetail(task)
  if (outcome.kind !== 'found') {
    return { kind: 'review', reason: `usage_detail_unavailable:${outcome.code}` }
  }
  if (outcome.detail.usageId !== usageId || outcome.detail.executionId !== executionId) {
    return { kind: 'review', reason: 'usage_reference_mismatch' }
  }
  return { kind: 'measured', usage: { executionId, usageId, measured: measuredMapOf(outcome.detail) } }
}

async function commitSettlement(
  runtime: TaskRuntime,
  task: TaskRecord,
  decision: SettlementDecision,
  now: Date,
): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    const fresh = await freshSucceededTask(runtime, task, tx)
    if (fresh === null) return
    if (fresh.executionId !== task.executionId || fresh.usageId !== task.usageId) return
    const events = await tx.listEvents(runtime.scope, task.id, 0)
    if (events.some((event) => eventMatches(event, 'task.budget_settled'))) return
    if (
      decision.kind === 'review' &&
      events.some((event) => eventMatches(event, 'task.budget_review_required', decision.reason)) &&
      (await tx.listReservations(task.id)).every(
        (row) =>
          row.reviewReason === decision.reason &&
          row.executionId === fresh.executionId &&
          row.usageId === fresh.usageId,
      )
    ) {
      return
    }
    const claimed = await tx.claimTask(fresh.id, fresh.version, {}, now, runtime.lease)
    if (claimed === null) return
    const result =
      decision.kind === 'measured' ? await tx.settleBudget(task.id, { ...decision.usage, now }) : decision
    await appendSettlementEvent(tx, runtime, claimed, result, now)
  })
}

export async function settleTaskUsage(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<void> {
  if (isTerminalConflictFrozen(task)) return
  const current = await freshSucceededTask(runtime, task)
  if (current === null) return
  const reservations = await runtime.store.listReservations(current.id)
  if (reservations.length === 0) return
  if (reservations.every((entry) => entry.status === 'settled')) {
    await commitSettlement(runtime, current, { kind: 'already_settled' }, now)
    return
  }
  if (reservations.some((entry) => entry.status !== 'reserved')) return
  const decision = await loadMeasuredUsage(runtime, current)
  try {
    await commitSettlement(runtime, current, decision, new Date())
  } catch (error) {
    // An abort may follow a partial account update. Record review only after the rollback.
    if (!(error instanceof LedgerAbort)) throw error
    await commitSettlement(runtime, current, { kind: 'review', reason: error.reason }, new Date())
  }
}
