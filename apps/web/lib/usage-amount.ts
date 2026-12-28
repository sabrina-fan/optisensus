import { cnyFromMicros, formatCny, readCny, type Cny } from './cny.ts'

export const feeUnit = 'provider_fee_micros'
export type UsageAmount = number | Cny | null
type Row = Record<string, unknown>

function quantity(key: string, old: unknown) {
  if (old === null && key === 'measuredQuantity') return null
  return typeof old === 'number' && Number.isSafeInteger(old) ? old : undefined
}

export function usageAmount(row: Row, key: string): UsageAmount | undefined {
  const old = row[key]
  const amount = row[key + 'Cny']
  if (row.unit !== feeUnit) return amount === undefined ? quantity(key, old) : undefined
  return feeAmount(row.feeCurrency, key, old, amount)
}

function feeAmount(currency: unknown, key: string, old: unknown, amount: unknown) {
  if (currency === null) {
    return amount === null && quantity(key, old) !== undefined ? null : undefined
  }
  if (currency !== undefined && currency !== 'CNY') return undefined
  const parsed = readCny(amount, old, key.endsWith('Delta'))
  if (parsed === undefined) return undefined
  return amount === undefined && typeof old === 'number' ? old : parsed
}

export function usageText(unit: string, value: UsageAmount): string {
  if (value === null) return '待核对'
  if (unit !== feeUnit) return typeof value === 'number' ? String(value) : '单位不符'
  return formatCny(typeof value === 'number' ? cnyFromMicros(value, true) : value)
}

export function usageUnit(unit: string) {
  return unit === feeUnit ? '供应商费用（人民币元）' : unit
}

function reservationValue(row: Row, key: string, optional: boolean) {
  if (optional && row[key] === undefined && row[key + 'Cny'] === undefined) return null
  return usageAmount(row, key)
}

export function reservationAmounts(row: Row, legacyStudio = false) {
  const estimatedAmount = usageAmount(row, 'estimatedAmount')
  const settledAmount = usageAmount(row, 'settledAmount')
  const reversedAmount = reservationValue(row, 'reversedAmount', legacyStudio)
  const measuredQuantity = reservationValue(row, 'measuredQuantity', legacyStudio)
  if (
    estimatedAmount === undefined ||
    settledAmount === undefined ||
    reversedAmount === undefined ||
    measuredQuantity === undefined
  )
    return undefined
  return { estimatedAmount, settledAmount, reversedAmount, measuredQuantity }
}

export function rawQuantity(value: UsageAmount) {
  if (typeof value === 'number') return value
  return value === null ? undefined : BigInt(value.amount.replace('.', '')).toString()
}
