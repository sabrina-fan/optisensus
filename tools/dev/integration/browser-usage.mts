import { IntegrationError, isRecord, type JsonRecord } from './safety.mts'
import { fieldOf, listOf, nestedRecord, numberField } from './browser-record.mts'

const TOTAL_KEYS = ['limitAmount', 'reservedAmount', 'settledAmount', 'reversedAmount', 'availableAmount']
const COUNT_KEYS = ['accounts', 'reservations', 'ledgerEntries']

function pickNumbers(record: JsonRecord | undefined, keys: readonly string[]): JsonRecord {
  const out: JsonRecord = {}
  for (const key of keys) out[key] = record ? numberField(record, key) : 0
  return out
}

function pickAccount(value: unknown): JsonRecord {
  const item = isRecord(value) ? value : {}
  return {
    id: fieldOf(item, 'id'),
    unit: fieldOf(item, 'unit'),
    ownerNamespace: fieldOf(item, 'ownerNamespace'),
    userId: fieldOf(item, 'userId'),
    ...pickNumbers(item, TOTAL_KEYS),
  }
}

function pickReservation(value: unknown): JsonRecord {
  const item = isRecord(value) ? value : {}
  return {
    id: fieldOf(item, 'id'),
    unit: fieldOf(item, 'unit'),
    status: fieldOf(item, 'status'),
    ownerNamespace: fieldOf(item, 'ownerNamespace'),
    userId: fieldOf(item, 'userId'),
    estimatedAmount: numberField(item, 'estimatedAmount'),
    settledAmount: numberField(item, 'settledAmount'),
    reversedAmount: numberField(item, 'reversedAmount'),
    measuredQuantity: fieldOf(item, 'measuredQuantity'),
    executionId: fieldOf(item, 'executionId'),
    usageId: fieldOf(item, 'usageId'),
  }
}

function pickLedger(value: unknown): JsonRecord {
  const item = isRecord(value) ? value : {}
  return {
    id: fieldOf(item, 'id'),
    unit: fieldOf(item, 'unit'),
    kind: fieldOf(item, 'kind'),
    ownerNamespace: fieldOf(item, 'ownerNamespace'),
    userId: fieldOf(item, 'userId'),
    reservedDelta: numberField(item, 'reservedDelta'),
    settledDelta: numberField(item, 'settledDelta'),
    reversedDelta: numberField(item, 'reversedDelta'),
    taskId: fieldOf(item, 'taskId'),
    reservationId: fieldOf(item, 'reservationId'),
    reason: fieldOf(item, 'reason'),
  }
}

export function safeUsageOf(payload: unknown): JsonRecord {
  const body = isRecord(payload) ? payload : {}
  return {
    status: fieldOf(body, 'status'),
    totals: pickNumbers(nestedRecord(body, 'totals'), TOTAL_KEYS),
    counts: pickNumbers(nestedRecord(body, 'counts'), COUNT_KEYS),
    accounts: listOf(body, 'accounts').map(pickAccount),
    reservations: listOf(body, 'reservations').map(pickReservation),
    ledgerEntries: listOf(body, 'ledgerEntries').map(pickLedger),
  }
}

function countOf(usage: JsonRecord, key: string): number {
  const counts = nestedRecord(usage, 'counts')
  return counts ? numberField(counts, key) : 0
}

function totalOf(usage: JsonRecord, key: string): number {
  const totals = nestedRecord(usage, 'totals')
  return totals ? numberField(totals, key) : 0
}

function assertUsageCounts(usage: JsonRecord, ledgerEntries: number, reservedAmount: number): void {
  if (countOf(usage, 'accounts') !== 2 || countOf(usage, 'reservations') !== 2) {
    throw new IntegrationError('BROWSER_USAGE_INVALID', '用量汇总的账户或预占条数与预期不符')
  }
  if (countOf(usage, 'ledgerEntries') !== ledgerEntries) {
    throw new IntegrationError(
      'BROWSER_USAGE_INVALID',
      `账本条数预期 ${ledgerEntries}，实际 ${countOf(usage, 'ledgerEntries')}`,
    )
  }
  if (totalOf(usage, 'reservedAmount') !== reservedAmount) {
    throw new IntegrationError(
      'BROWSER_USAGE_INVALID',
      `兼容汇总预占值预期 ${reservedAmount}，实际 ${totalOf(usage, 'reservedAmount')}`,
    )
  }
}

// 旧接口保留 totals，校验总数无法识别费用与时长互换，必须核到同一单位的三类记录。
function expectRow(rows: unknown[], expected: JsonRecord) {
  const items = Object.entries(expected)
  if (!rows.some((row) => isRecord(row) && items.every(([key, value]) => row[key] === value))) {
    throw new IntegrationError('BROWSER_USAGE_INVALID', '按单位核对账户、预占与流水失败')
  }
}

function assertUnits(usage: JsonRecord, settled: boolean) {
  const accounts = listOf(usage, 'accounts')
  const reservations = listOf(usage, 'reservations')
  const ledger = listOf(usage, 'ledgerEntries')
  if (accounts.length !== 2 || reservations.length !== 2 || ledger.length !== (settled ? 4 : 2))
    throw new IntegrationError('BROWSER_USAGE_INVALID', '实际用量记录条数与汇总不一致')
  for (const [unit, estimate, actual] of [
    ['provider_fee_micros', 300, 360],
    ['compute_ms', 1000, 1200],
  ] as const) {
    const reservedAmount = settled ? 0 : estimate
    const settledAmount = settled ? actual : 0
    expectRow(accounts, {
      unit,
      reservedAmount,
      settledAmount,
      availableAmount: 100000 - reservedAmount - settledAmount,
    })
    expectRow(reservations, {
      unit,
      estimatedAmount: estimate,
      settledAmount,
      ...(settled && { measuredQuantity: actual }),
    })
    expectRow(ledger, { unit, kind: 'reserve', reservedDelta: estimate, settledDelta: 0 })
    if (settled) expectRow(ledger, { unit, kind: 'settle', reservedDelta: -estimate, settledDelta: actual })
  }
}

export function assertReservedUsage(usage: JsonRecord): void {
  assertUsageCounts(usage, 2, 1300)
  assertUnits(usage, false)
  const reservations = Array.isArray(usage.reservations) ? usage.reservations : []
  for (const item of reservations) {
    if (isRecord(item) && item.status !== 'reserved') {
      throw new IntegrationError('BROWSER_USAGE_INVALID', '供应商执行前预占状态异常')
    }
  }
}

export function assertSettledUsage(usage: JsonRecord): void {
  assertUsageCounts(usage, 4, 0)
  assertUnits(usage, true)
  if (totalOf(usage, 'settledAmount') !== 1560) {
    throw new IntegrationError(
      'BROWSER_USAGE_INVALID',
      `兼容汇总结算值预期 1560，实际 ${totalOf(usage, 'settledAmount')}`,
    )
  }
  const reservations = Array.isArray(usage.reservations) ? usage.reservations : []
  for (const item of reservations) {
    if (isRecord(item) && item.status !== 'settled') {
      throw new IntegrationError('BROWSER_USAGE_INVALID', '结算后预占状态不是 settled')
    }
  }
}

export function assertUsageScope(
  usage: JsonRecord,
  expected: { ownerNamespace: string; userId: string },
): void {
  for (const key of ['accounts', 'reservations', 'ledgerEntries'] as const) {
    const items = Array.isArray(usage[key]) ? (usage[key] as unknown[]) : []
    for (const item of items) {
      if (!isRecord(item)) continue
      if (item.ownerNamespace !== expected.ownerNamespace || item.userId !== expected.userId) {
        throw new IntegrationError('BROWSER_USAGE_SCOPE_MISMATCH', `用量汇总 ${key} 存在跨身份记录`)
      }
    }
  }
}
