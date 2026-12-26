import type { BusinessModels } from '@optisensus/database'
import { listReservations } from './budget-access.js'
import type { BudgetReservationRecord } from './budget-records.js'
import type { TaskScope } from './task-records.js'
import { TaskError } from './task-policy.js'

export type ReservationScope = Pick<TaskScope, 'workspaceId' | 'ownerNamespace' | 'workbench'> & {
  readonly projectId?: string
}

export function assertReservationsInScope(
  reservations: readonly BudgetReservationRecord[],
  scope: ReservationScope,
): void {
  const outside = reservations.some(
    (entry) =>
      entry.workspaceId !== scope.workspaceId ||
      entry.ownerNamespace !== scope.ownerNamespace ||
      entry.workbench !== scope.workbench ||
      (scope.projectId !== undefined && entry.projectId !== scope.projectId),
  )
  if (outside) throw new TaskError('RESERVATION_NOT_FOUND', '预算预留不在当前作用域')
}

export async function requireScopedReservations(
  client: BusinessModels,
  taskId: string,
  scope: ReservationScope,
): Promise<BudgetReservationRecord[]> {
  const reservations = await listReservations(client, taskId)
  assertReservationsInScope(reservations, scope)
  return reservations
}

export async function listReservationsInScope(
  client: BusinessModels,
  taskId: string,
  scope: ReservationScope,
): Promise<BudgetReservationRecord[]> {
  return requireScopedReservations(client, taskId, scope)
}

export interface SettlementStep {
  readonly reservation: BudgetReservationRecord
  readonly measured: number
  readonly charge: number
}

export function planSettlement(
  reservations: readonly BudgetReservationRecord[],
  measured: Readonly<Record<string, number>>,
): SettlementStep[] | { readonly review: string } {
  const steps: SettlementStep[] = []
  for (const reservation of reservations) {
    const actual = measured[reservation.unit]
    if (actual === undefined || !Number.isSafeInteger(actual) || actual < 0) {
      return { review: `measured_usage_missing:${reservation.unit}` }
    }
    const numerator = BigInt(actual) * BigInt(reservation.multiplierNumerator)
    const denominator = BigInt(reservation.multiplierDenominator)
    const charge = (numerator + denominator - 1n) / denominator
    if (charge > BigInt(Number.MAX_SAFE_INTEGER)) return { review: `charge_overflow:${reservation.unit}` }
    steps.push({ reservation, measured: actual, charge: Number(charge) })
  }
  return steps
}
