import type {
  BudgetAccountSnapshot,
  JmBudgetEstimateResult,
  JmBudgetReconciliation,
  JmBudgetRowView,
  LedgerTotalsInput,
} from './budget-estimate-types.ts'
import { JmError } from './errors.ts'
import type { JmBudgetRequestRecord } from './types.ts'

type RequestAmounts = Pick<
  JmBudgetRequestRecord,
  'status' | 'reservedAmount' | 'settledAmount' | 'reversedAmount'
>

function ledgerAmount(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new JmError('JM_STATE_INCONSISTENT', '预算原单金额无效')
  return value
}

function requestTotals(requests: readonly RequestAmounts[]) {
  let taskReserved = 0
  let taskSettled = 0
  let taskReversed = 0
  for (const req of requests) {
    if (req.status === 'reserved' || req.status === 'review_required')
      taskReserved += ledgerAmount(req.reservedAmount)
    if (req.status === 'settled') {
      taskSettled += ledgerAmount(req.settledAmount)
      taskReversed += ledgerAmount(req.reversedAmount)
      if (req.reversedAmount > req.settledAmount)
        throw new JmError('JM_STATE_INCONSISTENT', '预算原单冲正超过结算金额')
    }
  }
  return {
    taskReserved: ledgerAmount(taskReserved),
    taskSettled: ledgerAmount(taskSettled),
    taskReversed: ledgerAmount(taskReversed),
  }
}

export function taskCommittedAmount(requests: readonly RequestAmounts[]): number {
  const { taskReserved, taskSettled, taskReversed } = requestTotals(requests)
  return ledgerAmount(taskReserved + (taskSettled - taskReversed))
}

// 旧任务仅在未提供 spent 时按零处理。投影后的 spent 已含本轮账本占用，不能重复相加。
export function taskBudgetUsed(task: {
  readonly spent?: unknown
  readonly budgetRequests: readonly RequestAmounts[]
}): number {
  const { spent = 0 } = task
  if (typeof spent !== 'number' || !Number.isFinite(spent) || spent < 0)
    throw new JmError('JM_STATE_INCONSISTENT', '任务已有支出无效')
  // 整数微元上限只向上取整所需额度，不改写旧支出。
  return Math.max(Math.ceil(spent), taskCommittedAmount(task.budgetRequests))
}

export function summarizeReconciliation(
  requests: readonly JmBudgetRequestRecord[],
  ledger: LedgerTotalsInput,
): JmBudgetReconciliation {
  const { taskReserved, taskSettled, taskReversed } = requestTotals(requests)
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
  account: Pick<BudgetAccountSnapshot, 'availableAmount'> | null,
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
