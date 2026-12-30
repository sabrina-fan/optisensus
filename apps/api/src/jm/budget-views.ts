import { requestMoney, ledgerMoney } from './money-views.ts'
import type { LedgerEntryRecord } from '../budget-records.ts'
import type { creditPlan } from './credit-plan.ts'
import type { JmBudgetEstimateResult, LedgerTotalsInput } from './budget-estimate.ts'
import type { JmBudgetRequestRecord } from './types.ts'

export type JmBudgetRequestView = {
  idempotency_key: string
  segment_index: number
  duration_sec: number
  resolution: JmBudgetRequestRecord['resolution']
  aspect_ratio: JmBudgetRequestRecord['aspectRatio']
  mode: JmBudgetRequestRecord['mode']
  quote_signature: string
  pricing_rule_id: string
  pricing_rule_version: number
  rate_per_second: number
  model_profile_key: string
  model_config_version: number
  model_id: string
  unit: JmBudgetRequestRecord['unit']
  reservation_id: string | null
  status: JmBudgetRequestRecord['status']
  estimated_amount: number
  reserved_amount: number
  settled_amount: number
  reversed_amount: number
  measured_quantity: number | null
  execution_id: string | null
  usage_id: string | null
  provider_request_id: string | null
  review_reason: string | null
  release_reason: string | null
  created_at: string
  updated_at: string
  settled_at: string | null
  released_at: string | null
}

type JmBudgetLedgerEntryView = {
  kind: LedgerEntryRecord['kind']
  reservation_id: string | null
  reserved_delta: number
  settled_delta: number
  reversed_delta: number
  idempotency_key: string
  reason: string | null
  created_at: string
}

export type JmBudgetDetailView = JmBudgetEstimateResult & {
  meter_only?: boolean
  credit_plan: ReturnType<typeof creditPlan>
  requests: JmBudgetRequestView[]
  ledger_entries: JmBudgetLedgerEntryView[]
}

export function requestViewOf(record: JmBudgetRequestRecord): JmBudgetRequestView {
  return {
    idempotency_key: record.idempotencyKey,
    segment_index: record.segmentIndex,
    duration_sec: record.durationSec,
    resolution: record.resolution,
    aspect_ratio: record.aspectRatio,
    mode: record.mode,
    quote_signature: record.quoteSignature,
    pricing_rule_id: record.pricingRuleId,
    pricing_rule_version: record.pricingRuleVersion,
    rate_per_second: record.ratePerSecond,
    model_profile_key: record.modelProfileKey,
    model_config_version: record.modelConfigVersion,
    model_id: record.modelId,
    unit: record.unit,
    reservation_id: record.reservationId,
    status: record.status,
    estimated_amount: record.estimatedAmount,
    ...requestMoney(record),
    reserved_amount: record.reservedAmount,
    settled_amount: record.settledAmount,
    reversed_amount: record.reversedAmount,
    measured_quantity: record.measuredQuantity,
    execution_id: record.executionId,
    usage_id: record.usageId,
    provider_request_id: record.providerRequestId,
    review_reason: record.reviewReason,
    release_reason: record.releaseReason,
    created_at: record.createdAt,
    updated_at: record.updatedAt,
    settled_at: record.settledAt,
    released_at: record.releasedAt,
  }
}

function ledgerEntrySafeView(entry: LedgerEntryRecord): JmBudgetLedgerEntryView {
  return {
    kind: entry.kind,
    ...ledgerMoney(entry),
    reservation_id: entry.reservationId,
    reserved_delta: entry.reservedDelta,
    settled_delta: entry.settledDelta,
    reversed_delta: entry.reversedDelta,
    idempotency_key: entry.idempotencyKey,
    reason: entry.reason,
    created_at: entry.createdAt.toISOString(),
  }
}

export function ledgerTotalsOf(entries: readonly LedgerEntryRecord[]): LedgerTotalsInput {
  let reserved = 0
  let settled = 0
  let reversed = 0
  for (const entry of entries) {
    reserved += entry.reservedDelta
    settled += entry.settledDelta
    reversed += entry.reversedDelta
  }
  return { reserved, settled, reversed, entryCount: entries.length }
}

export function budgetDetailView(
  estimate: JmBudgetEstimateResult,
  requests: readonly JmBudgetRequestRecord[],
  entries: readonly LedgerEntryRecord[],
  plan: JmBudgetDetailView['credit_plan'],
): JmBudgetDetailView {
  return {
    ...estimate,
    credit_plan: plan,
    requests: requests.map(requestViewOf),
    ledger_entries: entries.map(ledgerEntrySafeView),
  }
}
