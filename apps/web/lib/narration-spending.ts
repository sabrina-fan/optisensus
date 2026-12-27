import type { JmTaskBudget } from './narration-budget-types.ts'
import { formatAmount } from './narration-format.ts'

export type BudgetView = JmTaskBudget & { spending: ReturnType<typeof roundSpending> }

type Totals = Pick<
  JmTaskBudget,
  'reserved_total' | 'actual_spent_total' | 'gross_settled_total' | 'reversed_total' | 'reconciliation'
>

// 旧支出可含小数；扣除整数微元时保留原小数位，避免截断或浮点尾差。
function subtractWhole(spent: number, amount: number): string {
  if (spent < 1) return String(spent)
  const fraction = String(spent).split('.')[1]
  return formatAmount(Math.trunc(spent) - amount) + (fraction ? '.' + fraction : '')
}

function ledgerMatches(budget: Totals) {
  const {
    reconciliation: check,
    reserved_total,
    gross_settled_total,
    reversed_total,
    actual_spent_total,
  } = budget
  if (!check?.balanced || gross_settled_total - reversed_total !== actual_spent_total) return false
  const totals: [number, number, number][] = [
    [reserved_total, check.task_reserved_total, check.ledger_reserved_total],
    [gross_settled_total, check.task_settled_total, check.ledger_settled_total],
    [reversed_total, check.task_reversed_total, check.ledger_reversed_total],
    [actual_spent_total, check.task_net_total, check.ledger_net_total],
  ]
  return totals.every(
    ([value, task, ledger]) =>
      Number.isSafeInteger(value) && value >= 0 && value === task && value === ledger,
  )
}

// 只拆解同一份预算响应。spent 包含旧支出、本轮预留及冲正后的实耗。
export function roundSpending(spent: number, budget: Totals) {
  const { reserved_total: reserved, actual_spent_total: net } = budget
  const committed = reserved + net
  if (
    !ledgerMatches(budget) ||
    !Number.isFinite(spent) ||
    !Number.isSafeInteger(Math.ceil(spent)) ||
    spent < committed
  )
    return null

  return {
    used: formatAmount(Math.ceil(spent)),
    carried: subtractWhole(spent, committed),
    paid: subtractWhole(spent, reserved),
  }
}

export function spendingItems(budget: BudgetView | null): string[] {
  if (!budget?.spending) return ['费用待核对']
  const { used, carried, paid } = budget.spending
  return [
    `本轮占用 ${used} 微元`,
    `已预留 ${formatAmount(budget.reserved_total)} 微元`,
    `账本净实耗 ${formatAmount(budget.actual_spent_total)} 微元`,
    `旧支出 ${carried} 微元`,
    `累计已花费 ${paid} 微元`,
  ]
}
