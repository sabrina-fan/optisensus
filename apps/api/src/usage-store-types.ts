import type { BusinessTransaction } from '@optisensus/database'
import type { BudgetReviewAction, BudgetReviewStatus } from './budget-review-state.js'
import type {
  BudgetAccountRecord,
  BudgetReservationRecord,
  LedgerEntryRecord,
  UsageUnit,
} from './budget-records.js'
import type { UsageReviewActionInput, UsageReviewQuery } from './usage-review-types.js'

export type LedgerScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
}

export type UsageWriteScope = LedgerScope & {
  readonly actorUserId?: string
  readonly entitlementId?: string
  readonly projectId?: string
}

export type UsageAdminWrite = <T>(
  input: UsageWriteScope,
  lock: (tx: BusinessTransaction) => Promise<unknown>,
  write: (tx: BusinessTransaction) => Promise<T>,
) => Promise<T>

export type SetBudgetAccountInput = UsageWriteScope & {
  readonly userId: string
  readonly model: string
  readonly unit: UsageUnit
  readonly feeCurrency?: 'CNY' | null
  readonly limitAmount: number
  readonly createOnly?: true
  readonly now: Date
}

export type PricingRuleTermInput = {
  readonly unit: UsageUnit
  readonly feeCurrency?: 'CNY' | null
  readonly estimateAmount: number
  readonly multiplierNumerator: number
  readonly multiplierDenominator: number
}

export type CreatePricingRuleInput = UsageWriteScope & {
  readonly taskKind: string
  readonly operation: string
  readonly model: string
  readonly terms: readonly PricingRuleTermInput[]
  readonly now: Date
}

export type ReverseReservationInput = UsageWriteScope & {
  readonly reservationId: string
  readonly amount: number
  readonly requireCny?: boolean
  readonly reason: string
  readonly idempotencyKey: string
  readonly entryIdempotencyKey?: string
  readonly reviewActionId?: string
  readonly syncReview?: boolean
  readonly now: Date
}

export type ReverseReservationResult = {
  readonly kind: 'reversed' | 'replayed'
  readonly reservation: BudgetReservationRecord
  readonly entry: LedgerEntryRecord
}

type ProjectVisibility = {
  readonly visibleProjectIds?: readonly string[]
}

export type SummaryPageRequest = {
  readonly pageSize: number
  readonly cursor?: string
  readonly actor: string
  readonly manager: boolean
}

export type BudgetSummaryFilter = LedgerScope &
  ProjectVisibility & {
    readonly page?: SummaryPageRequest
    readonly userId?: string
    readonly model?: string
    readonly unit?: UsageUnit
    readonly taskId?: string
    readonly projectId?: string
  }

export type BudgetSummary = {
  readonly page?: {
    readonly counts: { accounts: number; reservations: number; ledgerEntries: number }
    readonly totals: Record<string, unknown>
    readonly totalsByUnit: Record<string, unknown>[]
    readonly nextCursor: string | null
  }
  readonly accounts: BudgetAccountRecord[]
  readonly reservations: BudgetReservationRecord[]
  readonly ledgerEntries: LedgerEntryRecord[]
}

export type BudgetReviewListInput = LedgerScope & ProjectVisibility & UsageReviewQuery

export type BudgetReviewDetailInput = LedgerScope & {
  readonly readerUserId?: string
  readonly projectId?: string
  readonly reviewId: string
}

export type ApplyBudgetReviewActionInput = LedgerScope & {
  readonly actorUserId: string
  readonly entitlementId?: string
  readonly projectId: string
  readonly reviewId: string
  readonly expectedVersion: number
  readonly action: BudgetReviewAction
  readonly reason: string
  readonly basis: string
  readonly idempotencyKey: string
  readonly amounts: readonly UsageReviewActionInput['amounts'][number][]
  readonly now: Date
}

export type BudgetReviewActionResponse = {
  readonly status: 'ok'
  readonly replayed: boolean
  readonly action: Record<string, unknown>
  readonly review: Record<string, unknown>
  readonly accounts: Record<string, unknown>[]
  readonly totals: Record<string, unknown>
  readonly totalsByUnit?: Record<string, unknown>[]
  readonly ledgerEntries: Record<string, unknown>[]
  readonly reconciliation: Record<string, unknown>
}

export type BudgetReviewListResult = {
  readonly status: 'ok'
  readonly scope: LedgerScope
  readonly filters: UsageReviewQuery
  readonly nextCursor: string | null
  readonly counts: {
    readonly total: number
    readonly byStatus: Readonly<Record<BudgetReviewStatus, number>>
  }
  readonly reviews: Record<string, unknown>[]
}

export type BudgetReviewDetailResult = {
  readonly status: 'ok'
  readonly scope: LedgerScope
  readonly review: Record<string, unknown>
  readonly actions: Record<string, unknown>[]
  readonly accounts: Record<string, unknown>[]
  readonly totals: Record<string, unknown>
  readonly totalsByUnit?: Record<string, unknown>[]
  readonly ledgerEntries: Record<string, unknown>[]
  readonly reconciliation: Record<string, unknown>
}

export type UsageReviewStore = {
  listBudgetReviews(input: BudgetReviewListInput): Promise<BudgetReviewListResult>
  getBudgetReview(input: BudgetReviewDetailInput): Promise<BudgetReviewDetailResult>
  applyBudgetReviewAction(input: ApplyBudgetReviewActionInput): Promise<BudgetReviewActionResponse>
}
