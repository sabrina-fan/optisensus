import { expect, test } from 'vitest'
import {
  assertReservedUsage,
  assertSettledUsage,
  assertSettlementResult,
  assertSettlementOrder,
} from './browser-usage.mts'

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

const order = { taskId: 't1', executionId: 'e1', usageId: 'u1' }
const displayed = { ...order, status: 'succeeded', ledgerCount: '4', error: '', busy: 'false' }

function settledOrder() {
  const summary = usage(true)
  return {
    ...summary,
    reservations: summary.reservations.map((row) => ({ ...row, ...order, id: row.unit })),
    ledgerEntries: summary.ledgerEntries.map((row) => ({
      ...row,
      id: row.unit + row.kind,
      taskId: order.taskId,
      reservationId: row.unit,
    })),
  }
}

test('BASE-008 重查失败时不能沿用上次成功的四条流水，错单与迟到的旧用量也不能签收', () => {
  for (const change of [
    { error: '账本暂不可读' },
    { taskId: 't2' },
    { executionId: 'e2' },
    { usageId: 'u0' },
  ]) {
    expect(() => assertSettlementResult({ ...displayed, ...change }, order)).toThrow(
      expect.objectContaining({ code: 'BROWSER_RECONCILE_FAILED' }),
    )
  }
  assertSettlementResult(displayed, order)
})

test('BASE-008 重复对账保留原预占和四条流水身份，允许乱序，拒绝等额换单', () => {
  const first = settledOrder()
  const next = settledOrder()
  next.ledgerEntries.reverse()
  assertSettlementOrder(next, order, first)
  next.ledgerEntries[0]!.id = 'other'
  expect(() => assertSettlementOrder(next, order, first)).toThrow(
    expect.objectContaining({ code: 'BROWSER_USAGE_INVALID' }),
  )
  const stale = settledOrder()
  stale.reservations[0]!.usageId = 'u0'
  expect(() => assertSettlementOrder(stale, order)).toThrow(
    expect.objectContaining({ code: 'BROWSER_USAGE_INVALID' }),
  )
})
