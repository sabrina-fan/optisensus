import type { BudgetReservationRecord, LedgerEntryRecord } from './budget-records.js'
import type { BudgetSummaryFilter, ReverseReservationInput, UsageWriteScope } from './usage-store-types.js'

export function sameReversal(
  entry: LedgerEntryRecord,
  reservation: BudgetReservationRecord,
  input: ReverseReservationInput,
): boolean {
  return (
    entry.kind === 'reversal' &&
    entry.reservationId === reservation.id &&
    entry.reversedDelta === input.amount &&
    entry.reason === input.reason
  )
}

export function projectWhere({
  projectId,
  visibleProjectIds,
}: Pick<BudgetSummaryFilter, 'projectId' | 'visibleProjectIds'>) {
  if (projectId === undefined)
    return visibleProjectIds === undefined ? {} : { projectId: { in: [...visibleProjectIds] } }
  if (visibleProjectIds && !visibleProjectIds.includes(projectId)) return { projectId: { in: [] } }
  return { projectId }
}

export function summaryWhere(filter: BudgetSummaryFilter): Record<string, unknown> {
  return {
    workspaceId: filter.workspaceId,
    ownerNamespace: filter.ownerNamespace,
    workbench: filter.workbench,
    ...(filter.userId === undefined ? {} : { userId: filter.userId }),
    ...(filter.model === undefined ? {} : { model: filter.model }),
    ...(filter.unit === undefined ? {} : { unit: filter.unit }),
    ...projectWhere(filter),
    ...(filter.taskId === undefined ? {} : { taskId: filter.taskId }),
  }
}

export function summaryAccountFilter(filter: BudgetSummaryFilter): Record<string, unknown> {
  return {
    workspaceId: filter.workspaceId,
    ownerNamespace: filter.ownerNamespace,
    workbench: filter.workbench,
    ...(filter.userId === undefined ? {} : { userId: filter.userId }),
    ...(filter.model === undefined ? {} : { model: filter.model }),
    ...(filter.unit === undefined ? {} : { unit: filter.unit }),
  }
}

export const SUMMARY_ACCOUNT_ORDER = [
  { userId: 'asc' as const },
  { model: 'asc' as const },
  { unit: 'asc' as const },
]

export function pricingVersionScope(input: {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly taskKind: string
  readonly operation: string
}) {
  return {
    workspaceId: input.workspaceId,
    ownerNamespace: input.ownerNamespace,
    workbench: input.workbench,
    taskKind: input.taskKind,
    operation: input.operation,
  }
}

export function pricingLockKey(versionScope: Record<string, unknown>): string {
  return 'pricing:' + JSON.stringify(versionScope)
}

export function reservationInWriteScope(row: Record<string, unknown>, input: UsageWriteScope): boolean {
  return (
    row.workspaceId === input.workspaceId &&
    row.ownerNamespace === input.ownerNamespace &&
    row.workbench === input.workbench &&
    (input.projectId === undefined || row.projectId === input.projectId)
  )
}

export function meetsReversalCurrency(
  reservation: BudgetReservationRecord,
  input: ReverseReservationInput,
): boolean {
  return (
    !input.requireCny || (reservation.unit === 'provider_fee_micros' && reservation.feeCurrency === 'CNY')
  )
}
