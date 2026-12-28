import { parseCnyInput, readCny, formatCny, cnyFromMicros, type Cny } from './cny.ts'

export type TaskMoney = { budget_cny?: Cny | null; spent_cny?: Cny | null }
export type BudgetInput = ({ budget: number; budget_cny?: never } | { budget_cny: Cny; budget?: never }) & {
  credit_budget?: number
}

export function taskMoney(record: Record<string, unknown>): TaskMoney {
  if (!('budget_cny' in record || 'spent_cny' in record)) return {}
  return {
    budget_cny: moneyField(record, 'budget'),
    spent_cny: moneyField(record, 'spent'),
  }
}
export function inputYuan(value: Cny | null | undefined) {
  return value?.amount.replace(/0+$/u, '').replace(/\.$/u, '') ?? ''
}
export function yuan(value: Cny | null | undefined) {
  return formatCny(value ?? null)
}
export function microsYuan(value: number | null) {
  return yuan(cnyFromMicros(value, true))
}
export function parseYuan(raw: string) {
  const value = parseCnyInput(raw)
  if (
    !value ||
    value.amount === '0.000000' ||
    BigInt(value.amount.replace('.', '')) > BigInt(Number.MAX_SAFE_INTEGER)
  )
    return { ok: false as const, message: '人民币预算须大于 0，最多 6 位小数，且不超过 9007199254.740991 元' }
  return { ok: true as const, value }
}

type Wire = Record<string, unknown>
export function moneyField(row: Wire, key: string) {
  const value = row[key + '_cny']
  return value == null ? null : (readCny(value, row[key], key === 'available_amount') ?? null)
}

export function budgetMoney(row: Wire) {
  return {
    task_budget_cny: moneyField(row, 'task_budget'),
    available_amount_cny: moneyField(row, 'available_amount'),
    reserved_total_cny: moneyField(row, 'reserved_total'),
    actual_spent_total_cny: moneyField(row, 'actual_spent_total'),
    estimated_remaining_cny: moneyField(row, 'estimated_remaining'),
    shortfall_cny: moneyField(row, 'shortfall'),
    estimated_total_cny: moneyField(row, 'estimated_total'),
  }
}

export function costMoney(row: Wire) {
  const state = row.cost_state
  const version = row.price_version
  const cost_state = state === 'pending' || state === 'confirmed' ? state : state == null ? null : 'conflict'
  return {
    price_source: priceSource(row, version),
    cost_state,
    price_version: typeof version === 'string' || typeof version === 'number' ? version : null,
    reversed_amount_cny: moneyField(row, 'reversed_amount'),
    estimated_amount_cny: moneyField(row, 'estimated_amount'),
    reserved_amount_cny: moneyField(row, 'reserved_amount'),
    calculated_cny: moneyField(row, 'calculated'),
    charged_cny: cost_state === 'confirmed' ? moneyField(row, 'charged') : null,
  }
}

export function verifiedCurrency(record: Wire, moneyKeys: readonly string[]) {
  const fields = moneyKeys.map((key) => ({
    key,
    wire: key.replace(/[A-Z]/gu, (c) => '_' + c.toLowerCase()) + '_cny',
  }))
  if (!fields.some(({ wire }) => wire in record)) return {}
  const valid = fields.every(
    ({ key, wire }) => wire in record && readCny(record[wire], record[key], true) !== undefined,
  )
  return valid ? { currency: 'CNY' as const } : null
}
function priceSource(row: Wire, version: unknown) {
  if (
    row.price_source === 'unknown' &&
    row.estimated_amount_cny === null &&
    typeof version === 'string' &&
    version.trim()
  )
    return 'unknown' as const
  if (row.price_source === 'admin' || row.price_source === 'provider') return row.price_source
  return null
}
