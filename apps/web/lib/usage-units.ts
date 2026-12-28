import { feeUnit, usageUnit, type UsageAmount } from './usage-amount.ts'
export type UsageTotals<T = number> = {
  limitAmount: T
  reservedAmount: T
  settledAmount: T
  reversedAmount: T
  availableAmount: T
}

export const totalKeys = [
  'limitAmount',
  'reservedAmount',
  'settledAmount',
  'reversedAmount',
  'availableAmount',
] as const

// 仅旧版合计允许用 null 表示无法无损表示的整数，账户行仍单独校验。
export function parseLegacyTotals(
  row: Record<string, unknown> | undefined,
): UsageTotals<number | null> | undefined {
  if (!row) return undefined
  const { limitAmount, reservedAmount, settledAmount, reversedAmount, availableAmount } = row
  if (
    !legacyValue(limitAmount) ||
    !legacyValue(reservedAmount) ||
    !legacyValue(settledAmount) ||
    !legacyValue(reversedAmount) ||
    !legacyValue(availableAmount)
  )
    return undefined
  return { limitAmount, reservedAmount, settledAmount, reversedAmount, availableAmount }
}

function legacyValue(value: unknown): value is number | null {
  return value === null || Number.isSafeInteger(value)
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

function unknownCurrency(account: Account) {
  return account.unit === feeUnit && totalKeys.every((key) => account[key] === null)
}

export const unknownFeeLabel = '供应商费用（币种待核对）'

// 旧客户端仍能核对原始整数。展示人民币前要求本账户有明确的币种依据。
export function displayAccount(account: Account & { id: string; feeCurrency?: 'CNY'; legacyAmounts?: true }) {
  if (
    account.unit !== feeUnit ||
    account.feeCurrency === 'CNY' ||
    totalKeys.some((key) => typeof account[key] === 'object' && account[key] !== null)
  ) {
    return { ...account, label: usageUnit(account.unit) }
  }
  return {
    ...account,
    label: unknownFeeLabel,
    limitAmount: null,
    reservedAmount: null,
    settledAmount: null,
    reversedAmount: null,
    availableAmount: null,
  }
}

export function budgetTotalsByUnit(accounts: readonly Account[]) {
  const groups = new Map<string | null, Account[]>()
  for (const account of accounts) {
    const key = unknownCurrency(account) ? null : account.unit
    const group = groups.get(key)
    if (group) group.push(account)
    else groups.set(key, [account])
  }
  return Array.from(groups, ([unit, group]) => ({
    unit: unit ?? feeUnit,
    ...(unit === null && { unknownCurrency: true }),
    limitAmount: sum(group, 'limitAmount'),
    reservedAmount: sum(group, 'reservedAmount'),
    settledAmount: sum(group, 'settledAmount'),
    reversedAmount: sum(group, 'reversedAmount'),
    availableAmount: sum(group, 'availableAmount'),
  }))
}
