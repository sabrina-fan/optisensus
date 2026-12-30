import { errorCode } from './budgeted-call-errors.ts'
import { logStructured } from './observability-log.js'
import { TaskError } from './task-policy.js'
import type { TaskStore } from './task-store.js'
import type { BudgetedCallHandle, UsageReference } from './budgeted-call-types.ts'

export async function markReview(
  store: TaskStore,
  handle: BudgetedCallHandle,
  reason: string,
  reference?: Partial<UsageReference>,
  now = new Date(),
): Promise<void> {
  const input = {
    executionId: reference?.executionId ?? null,
    usageId: reference?.usageId ?? null,
    now,
  }
  try {
    await store.markBudgetReview(handle.taskId, handle.scope, reason, input)
  } catch (error) {
    logStructured('error', 'budget.review_mark_failed', {
      taskId: handle.taskId,
      reason,
      errorCode: errorCode(error),
    })
    throw error
  }
}

export async function bindReference(
  store: TaskStore,
  handle: BudgetedCallHandle,
  reference: UsageReference,
  now: Date,
): Promise<boolean> {
  try {
    await store.bindReservationReferences(handle.taskId, handle.scope, {
      ...reference,
      now,
    })
    return true
  } catch (error) {
    if (error instanceof TaskError && error.code === 'LEDGER_IDEMPOTENCY_CONFLICT') {
      await markReview(store, handle, 'usage_reference_mismatch', undefined, now)
      return false
    }
    logStructured('error', 'budget.reference_bind_failed', {
      taskId: handle.taskId,
      errorCode: errorCode(error),
    })
    throw error
  }
}
