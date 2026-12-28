import type { BudgetAccountRecord } from './budget-records.js'
import { FEE_UNIT } from './budget-cny.js'
import { formatCnyDelta } from './cny.js'

function sum(accounts: readonly BudgetAccountRecord[]) {
  let limitAmount = 0n
  let reservedAmount = 0n
  let settledAmount = 0n
  let reversedAmount = 0n
  for (const account of accounts) {
    limitAmount += BigInt(account.limitAmount)
    reservedAmount += BigInt(account.reservedAmount)
    settledAmount += BigInt(account.settledAmount)
    reversedAmount += BigInt(account.reversedAmount)
  }
  return {
    limitAmount,
    reservedAmount,
    settledAmount,
    reversedAmount,
    availableAmount: limitAmount - reservedAmount - settledAmount + reversedAmount,
  }
}

type Amounts = ReturnType<typeof sum>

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

export function budgetTotals(accounts: readonly BudgetAccountRecord[], includeJmCurrency = false) {
  const groups = new Map<string, BudgetAccountRecord[]>()
  for (const row of accounts) {
    const key = row.unit + ':' + (row.feeCurrency ?? '')
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  // 旧客户端对单一单位的安全合计按原结构解码。混合或超界时另给精确分组。
  const exact = sum(accounts)
  const amounts = project(exact, legacy)
  const grouped = groups.size > 1 || Object.values(amounts).includes(null)
  const totalsByUnit = Array.from(groups.values(), (rows) => {
    const { unit, feeCurrency } = rows[0]!
    return { unit, feeCurrency: feeCurrency ?? null, ...project(sum(rows), (value) => value.toString()) }
  })
  // 旧版 totals 跨单位，仅供兼容。余额判断与展示均须使用各账户。
  const confirmed =
    accounts.length > 0 && accounts.every((a) => a.unit === FEE_UNIT && a.feeCurrency === 'CNY')
  return {
    totals: { ...amounts, ...(includeJmCurrency && confirmed && jmCurrency(exact)) },
    ...(grouped && { totalsByUnit }),
  }
}
