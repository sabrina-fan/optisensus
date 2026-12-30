import type { ModelCost } from './model-cost.js'
import type { BudgetReservationRecord } from './budget-records.js'
import type { TaskScope } from './task-records.js'
import type { UnifiedUsageDetail } from './unified-usage.js'

export type BudgetedCallScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly projectId: string
}

/** 已由业务服务核验的报价。仅用于预留，不能改变原单身份或进入供应商请求。 */
export type ConfirmedCallPrice = {
  readonly taskKind: string
  readonly pricingRuleId: string | null
}

export type BudgetedCallInput = {
  readonly price?: ConfirmedCallPrice
  readonly scope: BudgetedCallScope
  readonly userId: string
  readonly taskKind: string
  readonly operation: string
  readonly idempotencyKey: string
  readonly resolveModel: () => Promise<string>
}

export type BudgetedCallHandle = {
  readonly text?: TextOrder
  readonly video?: import('./video-order-types.js').VideoOrder
  readonly attemptId?: string
  readonly taskId: string
  readonly scope: TaskScope
  readonly userId: string
  readonly active: boolean
  readonly reservations: readonly BudgetReservationRecord[]
}

export type UsageReference = {
  readonly modelInvocationId?: string
  readonly modelRequestDigest?: string
  readonly modelReceipt?: Record<string, unknown>
  readonly usageId: string | null
  readonly executionId: string | null
}

export type UsageDetailReader = {
  (usageId: string): Promise<UnifiedUsageDetail>
  readCost?: (usageId: string) => Promise<ModelCost>
}

export type BudgetedReconcileOutcome =
  | { readonly kind: 'no_budget' }
  | { readonly kind: 'bound' }
  | { readonly kind: 'settled' | 'released' | 'noop' }
  | { readonly kind: 'review'; readonly reason: string }

export type TextOrder = {
  id: string
  keyDigest: string
  userId: string
  purpose: string
  profileKey: string
  configVersion: number
  model: string
} & BudgetedCallScope
