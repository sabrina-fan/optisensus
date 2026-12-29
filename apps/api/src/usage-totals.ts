import type { BudgetAccountRecord } from './budget-records.js'
import { FEE_UNIT } from './budget-cny.js'
import { formatCnyDelta } from './cny.js'

function zero() {
  return { limitAmount: 0n, reservedAmount: 0n, settledAmount: 0n, reversedAmount: 0n, availableAmount: 0n }
}

type Amounts = ReturnType<typeof zero>

function accumulate(values: Amounts, account: BudgetAccountRecord) {
  values.limitAmount += BigInt(account.limitAmount)
  values.reservedAmount += BigInt(account.reservedAmount)
  values.settledAmount += BigInt(account.settledAmount)
  values.reversedAmount += BigInt(account.reversedAmount)
  values.availableAmount =
    values.limitAmount - values.reservedAmount - values.settledAmount + values.reversedAmount
}

function project<T>(values: Amounts, convert: (amount: bigint) => T) {
  return {
    limitAmount: convert(values.limitAmount),
    reservedAmount: convert(values.reservedAmount),
    settledAmount: convert(values.settledAmount),
    reversedAmount: convert(values.reversedAmount),
    availableAmount: convert(values.availableAmount),
  }
}

function legacy(value: bigint) {
  return value >= Number.MIN_SAFE_INTEGER && value <= Number.MAX_SAFE_INTEGER ? Number(value) : null
}

// 跨账户合计可能超出单笔金额协议上界。精确原单位整数仍可从分组读取。
function cny(value: bigint) {
  return value < -999_999_999_999_999_999n || value > 999_999_999_999_999_999n ? null : formatCnyDelta(value)
}

function jmCurrency(values: Amounts) {
  return {
    limit_amount_cny: cny(values.limitAmount),
    reserved_amount_cny: cny(values.reservedAmount),
    settled_amount_cny: cny(values.settledAmount),
    reversed_amount_cny: cny(values.reversedAmount),
    available_amount_cny: cny(values.availableAmount),
  }
}

// 逐批累加，只保留各单位、币种的精确整数合计。
export function accountTotals() {
  const exact = zero()
  const groups = new Map<
    string,
    { unit: BudgetAccountRecord['unit']; feeCurrency: 'CNY' | null; amounts: Amounts }
  >()
  function add(account: BudgetAccountRecord) {
    const { unit, feeCurrency } = account
    const key = unit + ':' + (feeCurrency ?? '')
    const group = groups.get(key) ?? { unit, feeCurrency: feeCurrency ?? null, amounts: zero() }
    accumulate(group.amounts, account)
    groups.set(key, group)
    accumulate(exact, account)
  }
  function result(includeJmCurrency = false, alwaysGroup = false) {
    // 旧客户端对单一单位的安全合计按原结构解码。混合或超界时另给精确分组。
    const amounts = project(exact, legacy)
    const grouped = alwaysGroup || groups.size > 1 || Object.values(amounts).includes(null)
    const totalsByUnit = Array.from(groups.values(), (group) => ({
      unit: group.unit,
      feeCurrency: group.feeCurrency,
      ...project(group.amounts, (value) => value.toString()),
    }))
    // 旧版 totals 跨单位，仅供兼容。余额判断与展示均须使用各账户。
    const confirmed = groups.size === 1 && groups.has(FEE_UNIT + ':CNY')
    return {
      totals: { ...amounts, ...(includeJmCurrency && confirmed && jmCurrency(exact)) },
      ...(grouped && { totalsByUnit }),
    }
  }
  return { add, result }
}

export function budgetTotals(accounts: readonly BudgetAccountRecord[], includeJmCurrency = false) {
  const totals = accountTotals()
  for (const account of accounts) totals.add(account)
  return totals.result(includeJmCurrency)
}
