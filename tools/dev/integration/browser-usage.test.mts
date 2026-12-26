import { expect, test } from 'vitest'
import { assertReservedUsage, assertSettledUsage } from './browser-usage.mts'

function usage(settled: boolean) {
  const parts = [
    { unit: 'compute_ms', estimate: 1000, actual: 1200 },
    { unit: 'provider_fee_micros', estimate: 300, actual: 360 },
  ]
  const details = parts.map(({ unit, estimate, actual }) => ({
    unit,
    status: settled ? 'settled' : 'reserved',
    estimatedAmount: estimate,
    settledAmount: settled ? actual : 0,
    measuredQuantity: settled ? actual : null,
  }))
  return {
    counts: { accounts: 2, reservations: 2, ledgerEntries: settled ? 4 : 2 },
    totals: { reservedAmount: settled ? 0 : 1300, settledAmount: settled ? 1560 : 0 },
    accounts: details.map(({ unit, estimatedAmount, settledAmount }) => {
      const reservedAmount = settled ? 0 : estimatedAmount
      return { unit, reservedAmount, settledAmount, availableAmount: 100000 - settledAmount - reservedAmount }
    }),
    reservations: details,
    ledgerEntries: parts.flatMap(({ unit, estimate, actual }) => {
      const reserve = { unit, kind: 'reserve', reservedDelta: estimate, settledDelta: 0 }
      const settle = { unit, kind: 'settle', reservedDelta: -estimate, settledDelta: actual }
      return settled ? [reserve, settle] : [reserve]
    }),
  }
}

test('PL-002 预占和结算时即使兼容汇总相同也拒绝各类记录把费用与耗时互换', () => {
  for (const settled of [false, true]) {
    const validate = settled ? assertSettledUsage : assertReservedUsage
    validate(usage(settled))
    for (const name of ['accounts', 'reservations', 'ledgerEntries'] as const) {
      const swapped = usage(settled)
      for (const item of swapped[name])
        item.unit = item.unit === 'compute_ms' ? 'provider_fee_micros' : 'compute_ms'
      expect(() => validate(swapped)).toThrow(expect.objectContaining({ code: 'BROWSER_USAGE_INVALID' }))
    }
  }
})
