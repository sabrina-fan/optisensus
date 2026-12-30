import type { budgetMoney, costMoney } from './jm-cny.ts'
import type { Cny } from './cny.ts'
import type { JmTask } from './narration-types.ts'

export type JmTaskBudgetRow = Partial<ReturnType<typeof costMoney>> & {
  actual_spent_amount_cny?: Cny | null
  can_reserve?: boolean
  index: number
  duration: number
  profile: { resolution: string; aspect_ratio: string; mode: string; reference_mode: string }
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
  state: string
  active_request_id: string | null
  reservation_id: string | null
  review_reason: string | null
  provider_request_id: string | null
  basis: string
  pause_reason: string | null
}

export type JmTaskBudgetRequest = Partial<ReturnType<typeof costMoney>> & {
  settled_amount_cny?: Cny | null
  idempotency_key: string
  segment_index: number
  duration_sec: number
  resolution: string
  mode: string
  status: string
  estimated_amount: number
  reserved_amount: number
  settled_amount: number
  reversed_amount: number
  reservation_id: string | null
  execution_id: string | null
  usage_id: string | null
  provider_request_id: string | null
  review_reason: string | null
  release_reason: string | null
  updated_at: string
}

export type JmTaskBudgetLedgerEntry = {
  kind: string
  reservation_id: string | null
  reserved_delta: number
  settled_delta: number
  reversed_delta: number
  idempotency_key: string
  reason: string | null
  created_at: string
}

export type JmTaskBudgetReconciliation = {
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

export type CreditPlan = {
  limit: number
  committed: number | null
  remaining_estimate: number | null
  shortfall: number | null
  rows: { index: number; estimated: number | null; remaining: number | null }[]
}

export type JmTaskBudget = Partial<ReturnType<typeof budgetMoney>> & {
  meter_only?: boolean
  credit_plan?: CreditPlan | null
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
    available_amount_cny?: Cny | null
    available_amount: number
  } | null
  account_shortfall: number | null
  shortfall: number | null
  paused: boolean
  pause_reason: string | null
  pause_message: string | null
  rows: JmTaskBudgetRow[]
  requests: JmTaskBudgetRequest[]
  ledger_entries: JmTaskBudgetLedgerEntry[]
  reconciliation: JmTaskBudgetReconciliation
}

export type JmTaskBudgetMutationResult = {
  task: JmTask
  budget: JmTaskBudget
  replayed?: boolean
}
