import type { BudgetReservationRecord, BudgetAccountRecord, LedgerEntryRecord } from './budget-records.js'
import { formatCny, formatCnyDelta, readCnyMicros } from './cny.ts'

export const FEE_UNIT = 'provider_fee_micros'

export function legacyMicros(cny: unknown, legacy: unknown): number | null {
  const micros = readCnyMicros(cny, legacy)
  if (micros === null) return null
  if (micros > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Unsafe legacy micros')
  return Number(micros)
}

type FeeRecord = { feeCurrency?: 'CNY' | null }

function money(record: FeeRecord, value: number | null, format = formatCny) {
  if (record.feeCurrency !== 'CNY' || value === null) return null
  if (!Number.isSafeInteger(value)) throw new RangeError('Unsafe legacy micros')
  return format(BigInt(value))
}

export function accountCny(record: BudgetAccountRecord, available: number) {
  if (record.unit !== FEE_UNIT) return {}
  return {
    feeCurrency: record.feeCurrency ?? null,
    limitAmountCny: money(record, record.limitAmount),
    reservedAmountCny: money(record, record.reservedAmount),
    settledAmountCny: money(record, record.settledAmount),
    reversedAmountCny: money(record, record.reversedAmount),
    availableAmountCny: money(record, available, formatCnyDelta),
  }
}

export function reservationCny(record: BudgetReservationRecord) {
  if (record.unit !== FEE_UNIT) return {}
  return {
    feeCurrency: record.feeCurrency ?? null,
    estimatedAmountCny: money(record, record.estimatedAmount),
    settledAmountCny: money(record, record.settledAmount),
    reversedAmountCny: money(record, record.reversedAmount),
    measuredQuantityCny: money(record, record.measuredQuantity),
  }
}

export function entryCny(record: LedgerEntryRecord) {
  if (record.unit !== FEE_UNIT) return {}
  return {
    feeCurrency: record.feeCurrency ?? null,
    reservedDeltaCny: money(record, record.reservedDelta, formatCnyDelta),
    settledDeltaCny: money(record, record.settledDelta, formatCnyDelta),
    reversedDeltaCny: money(record, record.reversedDelta, formatCnyDelta),
  }
}

export function termCny(term: FeeRecord & { unit: string; estimateAmount: number }) {
  return term.unit === FEE_UNIT
    ? { feeCurrency: term.feeCurrency ?? null, estimateAmountCny: money(term, term.estimateAmount) }
    : {}
}

export function validLegacyFee(value: Record<string, unknown>): boolean {
  const fields = ['unit', 'measured', 'estimated', 'unknownCount']
  return (
    Object.keys(value).every((key) => fields.includes(key)) &&
    [value.measured, value.estimated].every((amount) => amount === null || Number.isSafeInteger(amount))
  )
}
