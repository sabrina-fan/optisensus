import type { BudgetReviewAction, BudgetReviewStatus } from './budget-review-state.js'

export type ReviewStatusFilter = 'pending' | 'all' | BudgetReviewStatus

export type UsageReviewQuery = {
  readonly projectId?: string
  readonly taskId?: string
  readonly userId?: string
  readonly model?: string
  readonly status: ReviewStatusFilter
  readonly limit: number
  readonly cursor?: string
}

export type UsageReviewDetailQuery = {
  readonly projectId?: string
}

export type ReviewAmountInput = {
  readonly reservationId: string
  readonly amount: number
  readonly requireCny: boolean
  readonly measuredQuantity?: number
}

export type UsageReviewActionInput = {
  readonly entitlementId?: string
  readonly projectId?: string
  readonly expectedVersion: number
  readonly action: BudgetReviewAction
  readonly reason: string
  readonly basis: string
  readonly idempotencyKey: string
  readonly amounts: readonly ReviewAmountInput[]
}
