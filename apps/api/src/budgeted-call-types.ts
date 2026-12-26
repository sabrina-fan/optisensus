import type { BudgetReservationRecord } from './budget-records.js'
import type { TaskScope } from './task-records.js'
import type { UnifiedUsageDetail } from './unified-usage.js'

export type BudgetedCallScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly projectId: string
}

export type BudgetedCallInput = {
  readonly scope: BudgetedCallScope
  readonly userId: string
  readonly taskKind: string
  readonly operation: string
  readonly idempotencyKey: string
  readonly resolveModel: () => Promise<string>
}

export type BudgetedCallHandle = {
  readonly taskId: string
  readonly scope: TaskScope
  readonly userId: string
  readonly active: boolean
  readonly reservations: readonly BudgetReservationRecord[]
}

export type UsageReference = {
  readonly usageId: string | null
  readonly executionId: string | null
}

export type UsageDetailReader = (usageId: string) => Promise<UnifiedUsageDetail>

export type BudgetedReconcileOutcome =
  | { readonly kind: 'no_budget' }
  | { readonly kind: 'bound' }
  | { readonly kind: 'settled' | 'released' | 'noop' }
  | { readonly kind: 'review'; readonly reason: string }
