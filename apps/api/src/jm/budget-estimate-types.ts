export type JmResolution = '480p' | '720p' | '1080p'
export type JmGenerationMode = 'standard' | 'draft'

export type JmSegmentProfile = {
  resolution: JmResolution
  aspectRatio: '9:16'
  mode: JmGenerationMode
  referenceMode: 'all_reference'
}

export type BudgetPricingRule = {
  feeCurrency?: 'CNY' | null
  id: string
  taskKind: string
  operation: string
  model: string
  version: number
  active: boolean
  unit: 'provider_fee_micros'
  ratePerSecond: number
  multiplierNumerator: number
  multiplierDenominator: number
}

export type BudgetAccountSnapshot = {
  model: string
  unit: string
  limitAmount: number
  reservedAmount: number
  settledAmount: number
  reversedAmount: number
  availableAmount: number
}

export type LedgerTotalsInput = {
  reserved: number
  settled: number
  reversed: number
  entryCount: number
}

export type JmPauseReason =
  | import('./video-preflight.ts').VideoPauseReason
  | 'PRICING_RULE_MISSING'
  | 'BUDGET_ACCOUNT_MISSING'
  | 'TASK_BUDGET_EXCEEDED'
  | 'ACCOUNT_BUDGET_EXCEEDED'
  | 'SEGMENT_ACTIVE'
  | 'REVIEW_REQUIRED'

export type JmBudgetRowState =
  | 'draft'
  | 'reserved'
  | 'review_required'
  | 'settled'
  | 'released'
  | 'cancelled'
  | 'imported'

export type JmBudgetRowView = {
  price_source?: import('../model-cost.ts').PriceSource
  price_version?: string | null
  video_signature?: string
  index: number
  duration: number
  profile: {
    resolution: JmResolution
    aspect_ratio: '9:16'
    mode: JmGenerationMode
    reference_mode: 'all_reference'
  }
  quote_signature: string
  pricing_status: 'configured' | 'unverified'
  pricing_rule_id: string | null
  pricing_rule_version: number | null
  rate_per_second: number | null
  estimated_amount: number | null
  reserved_amount: number
  actual_spent_amount: number
  gross_settled_amount: number
  reversed_amount: number
  remaining_estimate_amount: number | null
  state: JmBudgetRowState
  active_request_id: string | null
  reservation_id: string | null
  review_reason: string | null
  provider_request_id: string | null
  basis: string
  can_reserve: boolean
  pause_reason: JmPauseReason | null
}

export type JmBudgetReconciliation = {
  balanced: boolean
  ledger_reserved_total: number
  ledger_settled_total: number
  ledger_reversed_total: number
  ledger_net_total: number
  task_reserved_total: number
  task_settled_total: number
  task_reversed_total: number
  task_net_total: number
  diff_reserved: number
  diff_settled: number
  diff_reversed: number
  entry_count: number
}

export type JmBudgetEstimateResult = {
  unit: 'provider_fee_micros'
  pricing_status: 'configured' | 'partial' | 'unverified'
  estimated_remaining: number | null
  reserved_total: number
  actual_spent_total: number
  gross_settled_total: number
  reversed_total: number
  estimated_total: number | null
  task_budget: number
  task_budget_shortfall: number | null
  account: {
    model: string
    unit: string
    limit_amount: number
    reserved_amount: number
    settled_amount: number
    reversed_amount: number
    available_amount: number
  } | null
  account_shortfall: number | null
  shortfall: number | null
  paused: boolean
  pause_reason: JmPauseReason | null
  pause_message: string | null
  rows: JmBudgetRowView[]
  reconciliation: JmBudgetReconciliation
}
