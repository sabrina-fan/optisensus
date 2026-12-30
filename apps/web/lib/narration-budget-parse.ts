import { budgetMoney, costMoney, moneyField } from './jm-cny.ts'
import { asRecord, type JsonRecord } from './identity-client.ts'
import {
  isFiniteNumber,
  isNonEmptyText,
  isNonNegativeInt,
  isPositiveInt,
} from './narration-parse-primitives.ts'
import type {
  CreditPlan,
  JmTaskBudget,
  JmTaskBudgetLedgerEntry,
  JmTaskBudgetMutationResult,
  JmTaskBudgetReconciliation,
  JmTaskBudgetRequest,
  JmTaskBudgetRow,
} from './narration-budget-types.ts'
import type { JmTask } from './narration-types.ts'

function nullableInt(value: unknown): number | null | undefined {
  if (value === null) return null
  return isNonNegativeInt(value) ? value : undefined
}

function optText(value: unknown, max: number): string | null {
  return isNonEmptyText(value, max) ? value : null
}

function allNonNegative(record: JsonRecord, keys: readonly string[]): boolean {
  return keys.every((key) => isNonNegativeInt(record[key]))
}

function allFinite(record: JsonRecord, keys: readonly string[]): boolean {
  return keys.every((key) => isFiniteNumber(record[key]))
}

function parseBudgetRowProfile(value: unknown): JmTaskBudgetRow['profile'] | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const ok =
    isNonEmptyText(record.resolution, 32) &&
    isNonEmptyText(record.aspect_ratio, 32) &&
    isNonEmptyText(record.mode, 32) &&
    isNonEmptyText(record.reference_mode, 64)
  if (!ok) return undefined
  return {
    resolution: record.resolution as string,
    aspect_ratio: record.aspect_ratio as string,
    mode: record.mode as string,
    reference_mode: record.reference_mode as string,
  }
}

function parseBudgetRowAmounts(record: JsonRecord) {
  const estimated = nullableInt(record.estimated_amount)
  const remaining = nullableInt(record.remaining_estimate_amount)
  const nums = ['reserved_amount', 'actual_spent_amount', 'gross_settled_amount', 'reversed_amount']
  if (estimated === undefined || remaining === undefined || !allNonNegative(record, nums)) return undefined
  return {
    estimated_amount: estimated,
    reserved_amount: record.reserved_amount as number,
    actual_spent_amount: record.actual_spent_amount as number,
    gross_settled_amount: record.gross_settled_amount as number,
    reversed_amount: record.reversed_amount as number,
    remaining_estimate_amount: remaining,
  }
}

function rowHeaderValid(record: JsonRecord): boolean {
  if (record.pause_reason != null && !isNonEmptyText(record.pause_reason, 64)) return false
  const texts = isNonEmptyText(record.quote_signature, 128) && isNonEmptyText(record.state, 64)
  const nums = isPositiveInt(record.index) && isNonNegativeInt(record.duration)
  return texts && nums && isNonEmptyText(record.basis, 500)
}

function parseRowPricing(record: JsonRecord) {
  const status: 'configured' | 'unverified' | undefined =
    record.pricing_status === 'configured' || record.pricing_status === 'unverified'
      ? record.pricing_status
      : undefined
  const version = nullableInt(record.pricing_rule_version)
  const rate = nullableInt(record.rate_per_second)
  if (!status || version === undefined || rate === undefined) return undefined
  return {
    pricing_status: status,
    pricing_rule_id: optText(record.pricing_rule_id, 128),
    pricing_rule_version: version,
    rate_per_second: rate,
  }
}

function parseBudgetRow(value: unknown): JmTaskBudgetRow | undefined {
  const record = asRecord(value)
  if (!record || !rowHeaderValid(record)) return undefined
  if (record.can_reserve !== undefined && typeof record.can_reserve !== 'boolean') return undefined
  const profile = parseBudgetRowProfile(record.profile)
  const amounts = parseBudgetRowAmounts(record)
  const pricing = parseRowPricing(record)
  if (!profile || !amounts || !pricing) return undefined
  return {
    ...(record.can_reserve === undefined ? {} : { can_reserve: record.can_reserve }),
    index: record.index as number,
    duration: record.duration as number,
    profile,
    quote_signature: record.quote_signature as string,
    ...pricing,
    ...costMoney(record),
    actual_spent_amount_cny: moneyField(record, 'actual_spent_amount'),
    ...amounts,
    state: record.state as string,
    active_request_id: optText(record.active_request_id, 128),
    reservation_id: optText(record.reservation_id, 128),
    review_reason: optText(record.review_reason, 256),
    provider_request_id: optText(record.provider_request_id, 128),
    basis: record.basis as string,
    pause_reason: optText(record.pause_reason, 64),
  }
}

function requestFieldsValid(record: JsonRecord): boolean {
  const texts =
    isNonEmptyText(record.idempotency_key, 128) &&
    isNonEmptyText(record.resolution, 32) &&
    isNonEmptyText(record.mode, 32) &&
    isNonEmptyText(record.status, 64)
  const nums = ['duration_sec', 'estimated_amount', 'reserved_amount', 'settled_amount', 'reversed_amount']
  return texts && isPositiveInt(record.segment_index) && allNonNegative(record, nums)
}

function parseBudgetRequest(value: unknown): JmTaskBudgetRequest | undefined {
  const record = asRecord(value)
  if (!record || !requestFieldsValid(record)) return undefined
  return {
    idempotency_key: record.idempotency_key as string,
    ...costMoney(record),
    settled_amount_cny: moneyField(record, 'settled_amount'),
    segment_index: record.segment_index as number,
    duration_sec: record.duration_sec as number,
    resolution: record.resolution as string,
    mode: record.mode as string,
    status: record.status as string,
    estimated_amount: record.estimated_amount as number,
    reserved_amount: record.reserved_amount as number,
    settled_amount: record.settled_amount as number,
    reversed_amount: record.reversed_amount as number,
    reservation_id: optText(record.reservation_id, 128),
    execution_id: optText(record.execution_id, 128),
    usage_id: optText(record.usage_id, 128),
    provider_request_id: optText(record.provider_request_id, 128),
    review_reason: optText(record.review_reason, 256),
    release_reason: optText(record.release_reason, 256),
    updated_at: optText(record.updated_at, 64) ?? '',
  }
}

function parseLedgerEntry(value: unknown): JmTaskBudgetLedgerEntry | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const ok =
    isNonEmptyText(record.kind, 32) &&
    isNonEmptyText(record.idempotency_key, 256) &&
    isNonEmptyText(record.created_at, 64) &&
    allFinite(record, ['reserved_delta', 'settled_delta', 'reversed_delta'])
  if (!ok) return undefined
  return {
    kind: record.kind as string,
    reservation_id: optText(record.reservation_id, 128),
    reserved_delta: record.reserved_delta as number,
    settled_delta: record.settled_delta as number,
    reversed_delta: record.reversed_delta as number,
    idempotency_key: record.idempotency_key as string,
    reason: optText(record.reason, 256),
    created_at: record.created_at as string,
  }
}

function parseReconciliation(value: unknown): JmTaskBudgetReconciliation | undefined {
  const record = asRecord(value)
  const fields = [
    'ledger_reserved_total',
    'ledger_settled_total',
    'ledger_reversed_total',
    'ledger_net_total',
    'task_reserved_total',
    'task_settled_total',
    'task_reversed_total',
    'task_net_total',
    'diff_reserved',
    'diff_settled',
    'diff_reversed',
    'entry_count',
  ]
  if (!record || typeof record.balanced !== 'boolean' || !allFinite(record, fields)) return undefined
  return {
    balanced: record.balanced,
    ledger_reserved_total: record.ledger_reserved_total as number,
    ledger_settled_total: record.ledger_settled_total as number,
    ledger_reversed_total: record.ledger_reversed_total as number,
    ledger_net_total: record.ledger_net_total as number,
    task_reserved_total: record.task_reserved_total as number,
    task_settled_total: record.task_settled_total as number,
    task_reversed_total: record.task_reversed_total as number,
    task_net_total: record.task_net_total as number,
    diff_reserved: record.diff_reserved as number,
    diff_settled: record.diff_settled as number,
    diff_reversed: record.diff_reversed as number,
    entry_count: record.entry_count as number,
  }
}

function parseAccount(value: unknown): JmTaskBudget['account'] | undefined {
  if (value === null) return null
  const record = asRecord(value)
  const nums = ['limit_amount', 'reserved_amount', 'settled_amount', 'reversed_amount', 'available_amount']
  if (!record || !isNonEmptyText(record.model, 128) || !isNonEmptyText(record.unit, 64)) return undefined
  if (!allFinite(record, nums)) return undefined
  return {
    model: record.model as string,
    unit: record.unit as string,
    limit_amount: record.limit_amount as number,
    reserved_amount: record.reserved_amount as number,
    settled_amount: record.settled_amount as number,
    reversed_amount: record.reversed_amount as number,
    available_amount_cny: moneyField(record, 'available_amount'),
    available_amount: record.available_amount as number,
  }
}

function parseBudgetTotals(record: JsonRecord) {
  const nullable = {
    estimated_remaining: nullableInt(record.estimated_remaining),
    estimated_total: nullableInt(record.estimated_total),
    task_budget_shortfall: nullableInt(record.task_budget_shortfall),
    account_shortfall: nullableInt(record.account_shortfall),
    shortfall: nullableInt(record.shortfall),
  }
  const hasNullInvalid = Object.values(nullable).some((val) => val === undefined)
  const nums = ['reserved_total', 'actual_spent_total', 'gross_settled_total', 'reversed_total']
  if (hasNullInvalid || !allNonNegative(record, nums) || !isFiniteNumber(record.task_budget)) {
    return undefined
  }
  return {
    ...budgetMoney(record),
    estimated_remaining: nullable.estimated_remaining as number | null,
    estimated_total: nullable.estimated_total as number | null,
    task_budget_shortfall: nullable.task_budget_shortfall as number | null,
    account_shortfall: nullable.account_shortfall as number | null,
    shortfall: nullable.shortfall as number | null,
    reserved_total: record.reserved_total as number,
    actual_spent_total: record.actual_spent_total as number,
    gross_settled_total: record.gross_settled_total as number,
    reversed_total: record.reversed_total as number,
    task_budget: record.task_budget as number,
  }
}

function parseList<T>(value: unknown, parser: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items = value.map(parser)
  return items.every((item): item is T => item !== undefined) ? items : undefined
}

function parsePricingStatus(value: unknown): JmTaskBudget['pricing_status'] | undefined {
  return value === 'configured' || value === 'partial' || value === 'unverified' ? value : undefined
}

function parseCreditRow(value: unknown) {
  const row = asRecord(value)
  if (!row || !isPositiveInt(row.index)) return undefined
  const estimated = nullableInt(row.estimated)
  const remaining = nullableInt(row.remaining)
  if (estimated === undefined || remaining === undefined) return undefined
  return { index: row.index, estimated, remaining }
}

function parseCreditPlan(value: unknown): CreditPlan | null | undefined {
  if (value == null) return null
  const plan = asRecord(value)
  if (!plan || !isPositiveInt(plan.limit)) return undefined
  const rows = parseList(plan.rows, parseCreditRow)
  const committed = nullableInt(plan.committed)
  const remaining_estimate = nullableInt(plan.remaining_estimate)
  const shortfall = nullableInt(plan.shortfall)
  if (!rows || committed === undefined || remaining_estimate === undefined || shortfall === undefined)
    return undefined
  return { limit: plan.limit, committed, remaining_estimate, shortfall, rows }
}

function parseTaskBudget(value: unknown): JmTaskBudget | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const credit_plan = parseCreditPlan(record.credit_plan)
  if (credit_plan === undefined) return undefined
  return parseBudgetDetails(record, credit_plan)
}

function parseBudgetDetails(record: JsonRecord, credit_plan: CreditPlan | null): JmTaskBudget | undefined {
  if (typeof record.paused !== 'boolean') return undefined
  const totals = parseBudgetTotals(record)
  const account = parseAccount(record.account)
  const reconciliation = parseReconciliation(record.reconciliation)
  const pricingStatus = parsePricingStatus(record.pricing_status)
  const rows = parseList(record.rows, parseBudgetRow)
  const requests = parseList(record.requests, parseBudgetRequest)
  const ledgerEntries = parseList(record.ledger_entries, parseLedgerEntry)
  if (
    !totals ||
    account === undefined ||
    !reconciliation ||
    !pricingStatus ||
    !rows ||
    !requests ||
    !ledgerEntries
  ) {
    return undefined
  }
  return {
    ...(record.meter_only === true && { meter_only: true }),
    credit_plan,
    unit: 'provider_fee_micros',
    pricing_status: pricingStatus,
    ...totals,
    account,
    paused: record.paused,
    pause_reason: optText(record.pause_reason, 64),
    pause_message: optText(record.pause_message, 256),
    rows,
    requests,
    ledger_entries: ledgerEntries,
    reconciliation,
  }
}

export function parseTaskBudgetEnvelope(
  payload: unknown,
  parseTask: (raw: unknown) => JmTask | undefined,
): JmTaskBudgetMutationResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const task = parseTask(body.task)
  const budget = parseTaskBudget(body.budget)
  if (!task || !budget) return undefined
  return { task, budget, ...(typeof body.replayed === 'boolean' ? { replayed: body.replayed } : {}) }
}
