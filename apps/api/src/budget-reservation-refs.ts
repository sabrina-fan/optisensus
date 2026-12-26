import { randomUUID } from 'node:crypto'
import type { BusinessModels } from '@optisensus/database'
import { listReservations } from './budget-access.js'
import { TaskError } from './task-policy.js'
import { toReservation, type BudgetReservationRecord } from './budget-records.js'
import { requireScopedReservations, type ReservationScope } from './budget-lifecycle.js'

export async function bindReservationReferences(
  client: BusinessModels,
  taskId: string,
  scope: ReservationScope,
  input: {
    readonly executionId: string | null
    readonly usageId: string | null
    readonly now: Date
  },
): Promise<BudgetReservationRecord[]> {
  const reservations = await requireScopedReservations(client, taskId, scope)
  if (input.executionId === null && input.usageId === null) return reservations
  for (const reservation of reservations) {
    if (
      (reservation.executionId !== null &&
        input.executionId !== null &&
        reservation.executionId !== input.executionId) ||
      (reservation.usageId !== null && input.usageId !== null && reservation.usageId !== input.usageId)
    ) {
      throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '平台用量引用与已有预留不一致')
    }
  }
  await client.budgetReservation.updateMany({
    where: {
      taskId,
      status: 'reserved',
      executionId: null,
      usageId: null,
    },
    data: {
      executionId: input.executionId,
      usageId: input.usageId,
      updatedAt: input.now,
    },
  })
  return listReservations(client, taskId)
}

export async function markBudgetReview(
  client: BusinessModels,
  taskId: string,
  scope: ReservationScope,
  reason: string,
  input: {
    readonly executionId: string | null
    readonly usageId: string | null
    readonly now: Date
  },
): Promise<void> {
  const reservations = await requireScopedReservations(client, taskId, scope)
  if (reservations.length === 0) throw new TaskError('RESERVATION_NOT_FOUND', '预算预留记录不存在')
  for (const reservation of reservations) {
    if (reservation.status !== 'reserved') continue
    if (input.executionId !== null || input.usageId !== null) {
      await bindReservationReferences(client, taskId, scope, input)
    }
    const key = `review:${reservation.id}:${reason}`
    const found = await client.ledgerEntry.findFirst({
      where: { accountId: reservation.accountId, idempotencyKey: key },
    })
    if (found !== null) continue
    await client.ledgerEntry.create({
      data: {
        id: `bldg_${randomUUID()}`,
        accountId: reservation.accountId,
        workspaceId: reservation.workspaceId,
        ownerNamespace: reservation.ownerNamespace,
        projectId: reservation.projectId,
        workbench: reservation.workbench,
        userId: reservation.userId,
        model: reservation.model,
        unit: reservation.unit,
        taskId: reservation.taskId,
        reservationId: reservation.id,
        kind: 'review',
        reservedDelta: 0n,
        settledDelta: 0n,
        reversedDelta: 0n,
        idempotencyKey: key,
        reason,
        createdAt: input.now,
      },
    })
  }
}

export async function listReservationsByReference(
  client: BusinessModels,
  reference: { readonly usageId?: string; readonly executionId?: string },
  scope: ReservationScope,
): Promise<BudgetReservationRecord[]> {
  if (reference.usageId === undefined && reference.executionId === undefined) return []
  const rows = await client.budgetReservation.findMany({
    where: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      ...(scope.projectId === undefined ? {} : { projectId: scope.projectId }),
      ...(reference.usageId === undefined ? {} : { usageId: reference.usageId }),
      ...(reference.executionId === undefined ? {} : { executionId: reference.executionId }),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toReservation)
}
