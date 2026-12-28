import type { LedgerEntryRecord } from '../budget-records.ts'
import type { JmBudgetEstimateResult } from './budget-estimate-types.ts'
import type { JmBudgetRequestRecord, JmTaskRecord } from './types.ts'
import { taskBudgetUsed } from './budget-reconcile.ts'
import { money } from './money.ts'

function costView(req?: JmBudgetRequestRecord) {
  const cost = req?.cost ?? { state: null, charged: null, calculated: null, priceVersion: null }
  return {
    ...(req?.priceSource && { price_source: req.priceSource }),
    cost_state: cost.state,
    calculated_cny: money(cost.calculated),
    charged_cny: money(cost.state === 'confirmed' ? cost.charged : null),
    price_version: cost.priceVersion ?? req?.expectedPriceVersion ?? null,
  }
}

export function requestMoney(req: JmBudgetRequestRecord) {
  if (req.feeCurrency !== 'CNY') return {}
  return {
    rate_per_second_cny: money(req.ratePerSecond),
    estimated_amount_cny: money(req.priceSource === 'unknown' ? null : req.estimatedAmount),
    reserved_amount_cny: money(req.reservedAmount),
    settled_amount_cny: money(req.settledAmount),
    reversed_amount_cny: money(req.reversedAmount),
    measured_quantity_cny: money(req.measuredQuantity),
    ...costView(req),
  }
}

export function ledgerMoney(entry: LedgerEntryRecord) {
  if (entry.feeCurrency !== 'CNY') return {}
  return {
    reserved_delta_cny: money(entry.reservedDelta, true),
    settled_delta_cny: money(entry.settledDelta, true),
    reversed_delta_cny: money(entry.reversedDelta, true),
  }
}

export function snakeMoney<T extends object>(value: T, fields: readonly (keyof T & string)[]) {
  const extra: Record<string, ReturnType<typeof money>> = {}
  for (const field of fields) {
    const amount: unknown = value[field]
    if (typeof amount === 'number' || amount === null)
      extra[field.replace(/[A-Z]/gu, (c) => '_' + c.toLowerCase()) + '_cny'] = money(amount, true)
  }
  return extra
}
function amounts<T extends object>(value: T, fields: readonly (keyof T & string)[]) {
  return { ...value, ...snakeMoney(value, fields) }
}

export function moneyDetail<T extends JmBudgetEstimateResult>(task: JmTaskRecord, view: T): T {
  if (task.feeCurrency !== 'CNY') return view
  const account = view.account
    ? amounts(view.account, [
        'limit_amount',
        'reserved_amount',
        'settled_amount',
        'reversed_amount',
        'available_amount',
      ])
    : null
  const rows = view.rows.map((row) => {
    const req = task.budgetRequests.findLast((r) =>
      r.reservationId !== null
        ? r.reservationId === row.reservation_id
        : r.segmentIndex === row.index &&
          r.roundNumber === task.roundNumber &&
          (!row.active_request_id || r.idempotencyKey === row.active_request_id),
    )
    return {
      ...amounts(row, [
        'rate_per_second',
        'estimated_amount',
        'reserved_amount',
        'actual_spent_amount',
        'gross_settled_amount',
        'reversed_amount',
        'remaining_estimate_amount',
      ]),
      ...costView(req),
      ...(req?.priceSource === 'unknown' && {
        estimated_amount: null,
        estimated_amount_cny: null,
        pricing_status: 'unverified' as const,
        basis: '费用未知，可能超出预算',
      }),
    }
  })
  const reconciliation = moneyReconciliation(view)
  const result = {
    ...amounts(view, [
      'estimated_remaining',
      'reserved_total',
      'actual_spent_total',
      'gross_settled_total',
      'reversed_total',
      'estimated_total',
      'task_budget',
      'task_budget_shortfall',
      'account_shortfall',
      'shortfall',
    ]),
    available_amount_cny: money(task.budget - taskBudgetUsed(task), true),
    account,
    rows,
    reconciliation,
  }
  return result
}

function moneyReconciliation(view: JmBudgetEstimateResult) {
  return amounts(view.reconciliation, [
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
  ])
}
