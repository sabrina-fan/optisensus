import type { BudgetReservationRecord, MeasuredUsageInput } from './budget-records.js'
import type { ReservationScope } from './budget-scope.js'

export type ReleaseReservationOptions = {
  readonly tag?: string | undefined
  readonly enforcePlatformRejection?: boolean | undefined
  readonly reviewActionId?: string | null | undefined
}

export function settlementConflict(
  reservations: readonly BudgetReservationRecord[],
  input: MeasuredUsageInput,
): string | null {
  if (
    reservations.some(
      (entry) =>
        (entry.executionId !== null && entry.executionId !== input.executionId) ||
        (entry.usageId !== null && entry.usageId !== input.usageId),
    )
  ) {
    return 'usage_reference_mismatch'
  }
  return reservations.some((entry) => entry.status !== 'reserved') ? 'reservation_state_conflict' : null
}

export function lostModelReceipt(reason: string): boolean {
  return (
    reason === 'call_outcome_unknown:platform_unavailable' ||
    reason === 'call_outcome_unknown:platform_response_invalid' ||
    reason.startsWith('stream_interrupted')
  )
}

export type SpeechScope = Required<ReservationScope>

export type SpeechOrder = {
  readonly scope: SpeechScope
  readonly orderKey: string
  readonly purpose: string
  readonly usageId: string | null
  readonly submittedTaskId?: string
  readonly replayUserId?: string
  readonly rejection?: { readonly model: string; readonly userId: string }
}

export function speechTenant({ workspaceId, ownerNamespace, workbench }: SpeechScope) {
  return { workspaceId, ownerNamespace, workbench }
}

export function referenceMismatch(row: BudgetReservationRecord, input: SpeechOrder): boolean {
  const order = row.metadata?.speechOrder
  return (
    (order != null && order !== input.orderKey) ||
    (row.usageId !== null && input.usageId !== null && row.usageId !== input.usageId)
  )
}

export function firstAttempt(row: BudgetReservationRecord, attemptId: string): boolean {
  const ids = row.metadata?.pendingSubmissions
  return row.status === 'reserved' && Array.isArray(ids) && ids[0] === attemptId
}

export type ModelBinding = {
  userId: string
  attemptId: string
  proof: {
    modelRequestDigest: string
    modelInputDigest: string
    modelProfileKey: string
    modelPriceVersion?: string
  }
}

export type ReviewMark = {
  readonly taskId: string
  readonly scope: ReservationScope
  readonly reason: string
  readonly executionId: string | null
  readonly usageId: string | null
  readonly now: Date
}
