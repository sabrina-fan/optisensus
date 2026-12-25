import type { BudgetReservationRecord, SettleBudgetResult } from './budget-records.js'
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
    if (typeof total.measured === 'number') measured[total.unit] = total.measured
  }
  return measured
}

async function hasBudgetEvent(
  runtime: TaskRuntime,
  taskId: string,
  type: string,
  reason?: string,
): Promise<boolean> {
  const events = await runtime.store.listEvents(runtime.scope, taskId, 0)
  return events.some((event) => {
    if (event.type !== type) return false
    if (reason === undefined) return true
    const payload = event.payload as { reason?: unknown } | null
    return typeof payload === 'object' && payload !== null && payload.reason === reason
  })
}

async function recordBudgetReview(
  runtime: TaskRuntime,
  task: TaskRecord,
  reason: string,
  now: Date,
): Promise<void> {
  if (await hasBudgetEvent(runtime, task.id, 'task.budget_review_required', reason)) return
  await runtime.store.transaction(async (tx) => {
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.budget_review_required',
      { reason, executionId: task.executionId, usageId: task.usageId },
      now,
    )
  })
}

async function recordBudgetSettled(
  runtime: TaskRuntime,
  task: TaskRecord,
  reservations: readonly BudgetReservationRecord[],
  now: Date,
): Promise<void> {
  if (await hasBudgetEvent(runtime, task.id, 'task.budget_settled')) return
  await runtime.store.transaction(async (tx) => {
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.budget_settled',
      {
        executionId: task.executionId,
        usageId: task.usageId,
        reservations: reservations.map(reservationEventView),
      },
      now,
    )
  })
}

async function recordSettlementResult(
  runtime: TaskRuntime,
  task: TaskRecord,
  result: SettleBudgetResult,
  now: Date,
): Promise<void> {
  if (result.kind === 'settled') {
    await recordBudgetSettled(runtime, task, result.reservations, now)
    return
  }
  if (result.kind === 'already_settled') {
    const reservations = await runtime.store.listReservations(task.id)
    await recordBudgetSettled(runtime, task, reservations, now)
    return
  }
  if (result.kind === 'review') await recordBudgetReview(runtime, task, result.reason, now)
}

function usageValueOf(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

export async function settleTaskUsage(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<void> {
  if (isTerminalConflictFrozen(task)) return
  const reservations = await runtime.store.listReservations(task.id)
  if (reservations.length === 0) return
  if (reservations.every((entry) => entry.status === 'settled')) {
    await recordBudgetSettled(runtime, task, reservations, now)
    return
  }
  if (reservations.some((entry) => entry.status !== 'reserved')) return
  const usageId = usageValueOf(task.usageId)
  const executionId = usageValueOf(task.executionId)
  if (usageId === null || executionId === null) {
    await recordBudgetReview(runtime, task, 'usage_reference_missing', now)
    return
  }
  const outcome = await runtime.gateway.usageDetail(task)
  if (outcome.kind !== 'found') {
    await recordBudgetReview(runtime, task, `usage_detail_unavailable:${outcome.code}`, now)
    return
  }
  if (outcome.detail.usageId !== usageId || outcome.detail.executionId !== executionId) {
    await recordBudgetReview(runtime, task, 'usage_reference_mismatch', now)
    return
  }
  const result = await runtime.store.settleTaskBudget(task.id, {
    executionId,
    usageId,
    measured: measuredMapOf(outcome.detail),
    now,
  })
  await recordSettlementResult(runtime, task, result, now)
}
