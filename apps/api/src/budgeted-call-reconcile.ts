import { sha256Hex } from './mp-003-contract.js'
import type {
  BudgetedCallInput,
  BudgetedCallHandle,
  BudgetedReconcileOutcome,
  UsageReference,
} from './budgeted-call-types.ts'
import type { BudgetReservationRecord } from './budget-records.js'

export function callTaskIdOf(input: Omit<BudgetedCallInput, 'resolveModel'>): string {
  const digest = sha256Hex(
    JSON.stringify([
      input.scope.workspaceId,
      input.scope.ownerNamespace,
      input.scope.workbench,
      input.scope.projectId,
      input.userId,
      input.taskKind,
      input.operation,
      input.idempotencyKey,
    ]),
  )
  return `bcall_${digest.slice(0, 40)}`
}

export function referenceQuery(reference: UsageReference): { usageId?: string; executionId?: string } | null {
  if (reference.usageId === null && reference.executionId === null) return null
  return {
    ...(reference.usageId === null ? {} : { usageId: reference.usageId }),
    ...(reference.executionId === null ? {} : { executionId: reference.executionId }),
  }
}

export function groupHandle(taskId: string, group: readonly BudgetReservationRecord[]): BudgetedCallHandle {
  const first = group[0]!
  return {
    taskId,
    scope: {
      workspaceId: first.workspaceId,
      ownerNamespace: first.ownerNamespace,
      workbench: first.workbench,
      projectId: first.projectId,
    },
    userId: first.userId,
    active: true,
    reservations: group,
  }
}

export function groupReference(
  reference: UsageReference,
  group: readonly BudgetReservationRecord[],
): UsageReference {
  return {
    usageId: reference.usageId ?? group.find((entry) => entry.usageId !== null)?.usageId ?? null,
    executionId:
      reference.executionId ?? group.find((entry) => entry.executionId !== null)?.executionId ?? null,
  }
}

export function preferOutcome(
  current: BudgetedReconcileOutcome,
  next: BudgetedReconcileOutcome,
): BudgetedReconcileOutcome {
  return next.kind === 'noop' || next.kind === 'no_budget' ? current : next
}

export function groupByTaskId(
  reservations: readonly BudgetReservationRecord[],
): Map<string, BudgetReservationRecord[]> {
  const grouped = new Map<string, BudgetReservationRecord[]>()
  for (const reservation of reservations) {
    const list = grouped.get(reservation.taskId)
    if (list) list.push(reservation)
    else grouped.set(reservation.taskId, [reservation])
  }
  return grouped
}
