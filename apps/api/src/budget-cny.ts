import type { BudgetReservationRecord, BudgetAccountRecord, LedgerEntryRecord } from './budget-records.js'
import { formatCny, formatCnyDelta, readCnyMicros } from './cny.ts'

export const FEE_UNIT = 'provider_fee_micros'

export function legacyMicros(cny: unknown, legacy: unknown): number | null {
  const micros = readCnyMicros(cny, legacy)
  if (micros === null) return null
  if (micros > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Unsafe legacy micros')
  return Number(micros)
}

function money(value: number) {
  if (!Number.isSafeInteger(value)) throw new RangeError('Unsafe legacy micros')
  return formatCny(BigInt(value))
}

export function accountCny(record: BudgetAccountRecord, available: number) {
  if (record.unit !== FEE_UNIT) return {}
  return {
    limitAmountCny: money(record.limitAmount),
    reservedAmountCny: money(record.reservedAmount),
    settledAmountCny: money(record.settledAmount),
    reversedAmountCny: money(record.reversedAmount),
    availableAmountCny: money(available),
  }
}

export function reservationCny(record: BudgetReservationRecord) {
  if (record.unit !== FEE_UNIT) return {}
  return {
    estimatedAmountCny: money(record.estimatedAmount),
    settledAmountCny: money(record.settledAmount),
    reversedAmountCny: money(record.reversedAmount),
    measuredQuantityCny: record.measuredQuantity === null ? null : money(record.measuredQuantity),
  }
}

export function entryCny(record: LedgerEntryRecord) {
  if (record.unit !== FEE_UNIT) return {}
  return {
    reservedDeltaCny: formatCnyDelta(BigInt(record.reservedDelta)),
    settledDeltaCny: formatCnyDelta(BigInt(record.settledDelta)),
    reversedDeltaCny: formatCnyDelta(BigInt(record.reversedDelta)),
  }
}

export function termCny(term: { unit: string; estimateAmount: number }) {
  return term.unit === FEE_UNIT ? { estimateAmountCny: money(term.estimateAmount) } : {}
}
