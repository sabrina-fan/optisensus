import { formatCny, formatCnyDelta, readCnyMicros } from '../cny.ts'
import { JmError } from './errors.ts'

export type MoneyScope = { feeCurrency?: 'CNY' | null }
export function budgetBody(value: Record<string, unknown> | null | undefined) {
  if (!value || !Object.hasOwn(value, 'budget_cny')) return value
  try {
    const amount = readCnyMicros(value.budget_cny, value.budget)
    if (amount === null || amount <= 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) return null
    if (value.spent !== undefined && value.spent !== 0) return null
    return { ...value, budget: Number(amount) }
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
}

export function budgetUnit(value: Record<string, unknown>): MoneyScope {
  return Object.hasOwn(value, 'budget_cny') ? { feeCurrency: 'CNY' } : {}
}

export function money(value: number, delta?: boolean): ReturnType<typeof formatCny>
export function money(value: number | null, delta?: boolean): ReturnType<typeof formatCny> | null
export function money(value: number | null, delta = false) {
  if (value === null) return null
  if (!Number.isSafeInteger(value)) throw new JmError('JM_BUDGET_INVALID', '金额超出可用范围')
  return delta ? formatCnyDelta(BigInt(value)) : formatCny(BigInt(value))
}

export function taskMoney(task: MoneyScope & { budget: number; spent: number }) {
  if (task.feeCurrency !== 'CNY') return {}
  return { budget_cny: money(task.budget), spent_cny: money(task.spent) }
}

export function assertBudgetUnit(
  task: MoneyScope & { spent: number; budgetRequests: unknown[] },
  input: MoneyScope,
) {
  if (
    input.feeCurrency === 'CNY' &&
    task.feeCurrency !== 'CNY' &&
    (task.spent !== 0 || task.budgetRequests.length > 0)
  )
    throw new JmError('JM_BUDGET_INVALID', '请先核实历史支出的币种')
}

export function displayFee(task: MoneyScope, value: number) {
  return task.feeCurrency === 'CNY' ? money(value)?.amount + ' 元' : String(value)
}

export function quoteAmount(rate: number, duration: number) {
  if (!Number.isSafeInteger(rate) || !Number.isSafeInteger(duration))
    throw new JmError('JM_BUDGET_INVALID', '报价无效')
  const amount = BigInt(rate) * BigInt(duration)
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new JmError('JM_BUDGET_INVALID', '报价超出可用范围')
  return Number(amount)
}
