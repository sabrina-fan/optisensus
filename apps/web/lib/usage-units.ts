import { feeUnit, type UsageAmount } from './usage-amount.ts'
export type UsageTotals<T = number> = {
  limitAmount: T
  reservedAmount: T
  settledAmount: T
  reversedAmount: T
  availableAmount: T
}

const labels = new Map([
  ['provider_fee_micros', '供应商费用（微元）'],
  ['compute_ms', '算力（毫秒）'],
  ['input_tokens', '输入词元（Token）'],
  ['output_tokens', '输出词元（Token）'],
  ['total_tokens', '总词元数（Token）'],
  ['characters', '字符数'],
  ['audio_ms', '音频时长（毫秒）'],
])

export function unitLabel(unit: string) {
  return labels.get(unit) ?? unit
}

type Account = UsageTotals<UsageAmount> & { unit: string }

// 各单位独立限额。旧协议的单个账户必须是安全整数，多账户求和可超出安全整数范围。
function sum(accounts: readonly Account[], field: keyof UsageTotals) {
  let result = 0n
  for (const account of accounts) {
    const value = account[field]
    if (value === null) return null
    if (typeof value === 'number') {
      if (!Number.isSafeInteger(value)) return null
      result += BigInt(value)
    } else {
      if (account.unit !== feeUnit) return null
      result += BigInt(value.amount.replace('.', ''))
    }
  }
  return result
}

export function budgetTotalsByUnit(accounts: readonly Account[]) {
  const groups = new Map<string, Account[]>()
  for (const account of accounts) {
    const group = groups.get(account.unit)
    if (group) group.push(account)
    else groups.set(account.unit, [account])
  }
  return Array.from(groups, ([unit, group]) => ({
    unit,
    limitAmount: sum(group, 'limitAmount'),
    reservedAmount: sum(group, 'reservedAmount'),
    settledAmount: sum(group, 'settledAmount'),
    reversedAmount: sum(group, 'reversedAmount'),
    availableAmount: sum(group, 'availableAmount'),
  }))
}
