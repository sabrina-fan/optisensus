import type { JmBudgetRequestRecord as Order, JmTaskRecord } from './jm/types.js'
import type {
  BudgetReservationRecord,
  MeasuredUsageInput,
  PricingRuleRecord,
  SettleBudgetResult,
  UsageUnit,
} from './budget-records.js'
import type { ReverseReservationInput, ReverseReservationResult } from './usage-store.js'

export type JmLedgerScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
}

export type ReserveJmBudgetInput = JmLedgerScope & {
  readonly projectId: string
  readonly userId: string
  readonly model: string
  readonly unit: UsageUnit
  readonly ledgerTaskKey: string
  readonly jmTaskId?: string
  readonly metadata?: Record<string, unknown> | null
  readonly pricingRuleId: string
  readonly feeCurrency?: 'CNY' | null
  readonly estimatedAmount: number
  readonly multiplierNumerator: number
  readonly multiplierDenominator: number
  readonly now: Date
}

export type ReserveJmBudgetResult = {
  readonly kind: 'reserved' | 'replayed'
  readonly reservation: BudgetReservationRecord
}

export type JmBudgetLockScope = JmLedgerScope & {
  readonly projectId: string
}

export type JmBudgetLedgerTx = {
  postVideo(task: JmTaskRecord, order: Order, prior: Order, now: Date): Promise<void>
  saveUnheld(task: JmTaskRecord, order: Order, now: Date): Promise<JmTaskRecord>
  lockGeneration(): Promise<void>
  reservationForTaskKey(ledgerTaskKey: string): Promise<BudgetReservationRecord | null>
  findActivePricingRules(): Promise<PricingRuleRecord[]>
  reserveJmBudget(input: ReserveJmBudgetInput): Promise<ReserveJmBudgetResult>
  settleTaskBudget(ledgerTaskKey: string, input: MeasuredUsageInput): Promise<SettleBudgetResult>
  releaseTaskBudget(
    ledgerTaskKey: string,
    reason: string,
    now: Date,
    tag?: string,
  ): Promise<BudgetReservationRecord[]>
  reverseReservation(input: ReverseReservationInput): Promise<ReverseReservationResult>
  markBudgetReview(
    ledgerTaskKey: string,
    reason: string,
    input: {
      readonly executionId: string | null
      readonly usageId: string | null
      readonly now: Date
    },
  ): Promise<void>
  updateReservationMetadata(ledgerTaskKey: string, patch: Record<string, unknown>, now: Date): Promise<void>
  hydrateTask(task: JmTaskRecord): Promise<JmTaskRecord>
}
