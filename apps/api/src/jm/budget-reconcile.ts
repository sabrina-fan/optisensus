import type {
  BudgetAccountSnapshot,
  JmBudgetEstimateResult,
  JmBudgetReconciliation,
  JmBudgetRowView,
  LedgerTotalsInput,
} from './budget-estimate-types.ts'
import type { JmBudgetRequestRecord } from './types.ts'

export function summarizeReconciliation(
  requests: readonly JmBudgetRequestRecord[],
  ledger: LedgerTotalsInput,
): JmBudgetReconciliation {
  let taskReserved = 0
  let taskSettled = 0
  let taskReversed = 0
  for (const req of requests) {
    if (req.status === 'reserved' || req.status === 'review_required') taskReserved += req.reservedAmount
    if (req.status === 'settled') {
      taskSettled += req.settledAmount
      taskReversed += req.reversedAmount
    }
  }
  const diffReserved = taskReserved - ledger.reserved
  const diffSettled = taskSettled - ledger.settled
  const diffReversed = taskReversed - ledger.reversed
  return {
    balanced: diffReserved === 0 && diffSettled === 0 && diffReversed === 0,
    ledger_reserved_total: ledger.reserved,
    ledger_settled_total: ledger.settled,
    ledger_reversed_total: ledger.reversed,
    ledger_net_total: ledger.settled - ledger.reversed,
    task_reserved_total: taskReserved,
    task_settled_total: taskSettled,
    task_reversed_total: taskReversed,
    task_net_total: taskSettled - taskReversed,
    diff_reserved: diffReserved,
    diff_settled: diffSettled,
    diff_reversed: diffReversed,
    entry_count: ledger.entryCount,
  }
}

export function computeTotals(
  rows: readonly JmBudgetRowView[],
  reconciliation: JmBudgetReconciliation,
  taskBudget: number,
  account: BudgetAccountSnapshot | null,
  taskUsed: number,
) {
  const unknown = rows.some((row) => row.remaining_estimate_amount === null)
  const remaining = unknown ? null : rows.reduce((sum, row) => sum + (row.remaining_estimate_amount ?? 0), 0)
  const reserved = reconciliation.task_reserved_total
  const actual = reconciliation.task_net_total
  const estimated = remaining === null ? null : taskUsed + remaining
  const taskShortfall = estimated === null ? null : Math.max(0, estimated - taskBudget)
  const accountShortfall =
    remaining === null
      ? null
      : account === null
        ? remaining
        : Math.max(0, remaining - account.availableAmount)
  const shortfall =
    taskShortfall === null && accountShortfall === null
      ? null
      : Math.max(taskShortfall ?? 0, accountShortfall ?? 0)
  return { remaining, reserved, actual, estimated, taskShortfall, accountShortfall, shortfall }
}

export function publicAccountOf(account: BudgetAccountSnapshot | null): JmBudgetEstimateResult['account'] {
  if (!account) return null
  return {
    model: account.model,
    unit: account.unit,
    limit_amount: account.limitAmount,
    reserved_amount: account.reservedAmount,
    settled_amount: account.settledAmount,
    reversed_amount: account.reversedAmount,
    available_amount: account.availableAmount,
  }
}
