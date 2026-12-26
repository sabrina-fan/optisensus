function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key))
}

function allDefined<T extends Record<string, unknown>>(
  value: T,
): value is { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.values(value).every((entry) => entry !== undefined)
}

const VIEW_KEYS = [
  'usageId',
  'subjectKind',
  'subjectId',
  'executionId',
  'assetVersionId',
  'state',
  'quantity',
] as const
const DETAIL_KEYS = [...VIEW_KEYS, 'receipts', 'totals'] as const
const TOTAL_KEYS = ['unit', 'measured', 'estimated', 'unknownCount'] as const
const METER_KEYS = ['unit', 'source', 'quantity'] as const
const RECEIPT_KEYS = [
  'receiptId',
  'executionId',
  'usageId',
  'attemptId',
  'provider',
  'providerRequestId',
  'receiptKey',
  'sequence',
  'outcome',
  'contentDigest',
  'receivedAt',
  'meters',
] as const

export const UNIFIED_USAGE_UNITS = [
  'provider_fee_micros',
  'compute_ms',
  'input_tokens',
  'output_tokens',
  'total_tokens',
  'characters',
  'audio_ms',
] as const

type UnifiedUsageUnit = (typeof UNIFIED_USAGE_UNITS)[number]
export type UnifiedUsageState = 'reserved' | 'settled' | 'released' | 'unknown'

export type UnifiedUsageView = {
  readonly usageId: string
  readonly subjectKind: string
  readonly subjectId: string
  readonly executionId: string | null
  readonly assetVersionId: string | null
  readonly state: UnifiedUsageState
  readonly quantity: number
}

type UnifiedUsageTotal = {
  readonly unit: UnifiedUsageUnit
  readonly measured: number | null
  readonly estimated: number | null
  readonly unknownCount: number
}

type UnifiedUsageMeter = {
  readonly unit: UnifiedUsageUnit
  readonly source: string
  readonly quantity: number | null
}

type UnifiedUsageReceipt = {
  readonly receiptId: string
  readonly executionId: string | null
  readonly usageId: string | null
  readonly attemptId: string | null
  readonly provider: string | null
  readonly providerRequestId: string | null
  readonly receiptKey: string | null
  readonly sequence: number
  readonly outcome: string
  readonly contentDigest: string | null
  readonly receivedAt: string | null
  readonly meters: readonly UnifiedUsageMeter[]
}

export type UnifiedUsageDetail = UnifiedUsageView & {
  readonly receipts: readonly UnifiedUsageReceipt[]
  readonly totals: readonly UnifiedUsageTotal[]
}

export const UNIFIED_USAGE_PATHS = {
  usage: (usageId: string) => `/v1/usage/${encodeURIComponent(usageId)}`,
  detail: (usageId: string) => `/v1/usage/${encodeURIComponent(usageId)}/detail`,
} as const

const states: readonly UnifiedUsageState[] = ['reserved', 'settled', 'released', 'unknown']
const usageIdPattern = /^[A-Za-z0-9._:-]{1,128}$/u

function nonEmptyText(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 && value.length <= 128 ? value : undefined
}

function nonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function nonNegativeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function nullableText(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null
  return nonEmptyText(value)
}

function unitOf(value: unknown): UnifiedUsageUnit | undefined {
  return UNIFIED_USAGE_UNITS.find((unit) => unit === value)
}

function stateOf(value: unknown): UnifiedUsageState | undefined {
  return states.find((state) => state === value)
}

function parseTotal(value: unknown): UnifiedUsageTotal | undefined {
  if (!isRecord(value) || !exactKeys(value, TOTAL_KEYS)) return undefined
  const unit = unitOf(value.unit)
  const measured = value.measured === null ? null : nonNegativeNumber(value.measured)
  const estimated = value.estimated === null ? null : nonNegativeNumber(value.estimated)
  const unknownCount = nonNegativeInt(value.unknownCount)
  if (unit === undefined || measured === undefined || estimated === undefined || unknownCount === undefined) {
    return undefined
  }
  return { unit, measured, estimated, unknownCount }
}

function parseTotals(value: unknown): UnifiedUsageTotal[] | undefined {
  if (!Array.isArray(value) || value.length > 64) return undefined
  const totals: UnifiedUsageTotal[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    const total = parseTotal(raw)
    if (total === undefined || seen.has(total.unit)) return undefined
    seen.add(total.unit)
    totals.push(total)
  }
  return totals
}

function parseMeter(value: unknown): UnifiedUsageMeter | undefined {
  if (!isRecord(value) || !exactKeys(value, METER_KEYS)) return undefined
  const unit = unitOf(value.unit)
  const source = nonEmptyText(value.source)
  const quantity = value.quantity === null ? null : nonNegativeNumber(value.quantity)
  if (unit === undefined || source === undefined || quantity === undefined) return undefined
  return { unit, source, quantity }
}

function parseMeters(value: unknown): UnifiedUsageMeter[] | undefined {
  if (!Array.isArray(value) || value.length > 64) return undefined
  const meters: UnifiedUsageMeter[] = []
  for (const raw of value) {
    const meter = parseMeter(raw)
    if (meter === undefined) return undefined
    meters.push(meter)
  }
  return meters
}

function parseReceipt(value: unknown): UnifiedUsageReceipt | undefined {
  if (!isRecord(value) || !exactKeys(value, RECEIPT_KEYS)) return undefined
  const fields = {
    receiptId: nonEmptyText(value.receiptId),
    executionId: nullableText(value.executionId),
    usageId: nullableText(value.usageId),
    attemptId: nullableText(value.attemptId),
    provider: nullableText(value.provider),
    providerRequestId: nullableText(value.providerRequestId),
    receiptKey: nullableText(value.receiptKey),
    sequence: nonNegativeInt(value.sequence),
    outcome: nonEmptyText(value.outcome),
    contentDigest: nullableText(value.contentDigest),
    receivedAt: nullableText(value.receivedAt),
  }
  if (!allDefined(fields)) return undefined
  const meters = parseMeters(value.meters)
  return meters === undefined ? undefined : { ...fields, meters }
}

function parseUsageId(value: unknown): string | undefined {
  return typeof value === 'string' && usageIdPattern.test(value) ? value : undefined
}

function parseViewCore(value: unknown, keys: readonly string[] = VIEW_KEYS): UnifiedUsageView | undefined {
  if (!isRecord(value) || !exactKeys(value, keys)) return undefined
  const fields = {
    usageId: parseUsageId(value.usageId),
    subjectKind: nonEmptyText(value.subjectKind),
    subjectId: nonEmptyText(value.subjectId),
    executionId: nullableText(value.executionId),
    assetVersionId: nullableText(value.assetVersionId),
    state: stateOf(value.state),
    quantity: nonNegativeNumber(value.quantity),
  }
  return allDefined(fields) ? fields : undefined
}

export function parseUnifiedUsage(value: unknown): UnifiedUsageView | undefined {
  return parseViewCore(value)
}

export function parseUnifiedUsageDetail(value: unknown): UnifiedUsageDetail | undefined {
  const core = parseViewCore(value, DETAIL_KEYS)
  if (core === undefined || !isRecord(value) || !Array.isArray(value.receipts)) return undefined
  if (value.receipts.length > 128) return undefined
  const totals = parseTotals(value.totals)
  if (totals === undefined) return undefined
  const receipts: UnifiedUsageReceipt[] = []
  for (const raw of value.receipts) {
    const receipt = parseReceipt(raw)
    if (receipt === undefined) return undefined
    if (receipt.usageId !== null && receipt.usageId !== core.usageId) return undefined
    receipts.push(receipt)
  }
  return { ...core, receipts, totals }
}

// MP-010 的模型调用没有媒体执行号。无供应商编号时中台以调用号占位，不伪造上游单号。
export function modelUsageIdentity(detail: UnifiedUsageDetail, invocationId: string | null) {
  if (!invocationId || detail.subjectKind !== 'model_invocation' || detail.subjectId !== invocationId) return
  if (detail.executionId !== null) return
  const id = detail.receipts[0]?.providerRequestId
  if (
    detail.receipts.some(
      (r) =>
        r.executionId !== null ||
        r.usageId !== detail.usageId ||
        !r.providerRequestId ||
        r.providerRequestId !== id,
    )
  )
    return
  return { receiptRequestId: id ?? null, providerRequestId: id === invocationId ? null : (id ?? null) }
}

export function measuredQuantityOf(detail: UnifiedUsageDetail, unit: string): number | null {
  const total = detail.totals.find((entry) => entry.unit === unit)
  if (total === undefined || total.unknownCount > 0 || total.measured === null) return null
  return Number.isSafeInteger(total.measured) ? total.measured : null
}

// 中台会把七个单位都列出。未使用的空栏不代表实测零，也不能抵扣对应单位的预留。
function unusedTotal(total: UnifiedUsageTotal): boolean {
  return total.measured === null && total.estimated === null && total.unknownCount === 0
}

export function unmeasuredUnitOf(detail: UnifiedUsageDetail): string | null {
  const total = detail.totals.find(
    (entry) => !unusedTotal(entry) && (entry.unknownCount > 0 || !Number.isSafeInteger(entry.measured)),
  )
  return total?.unit ?? null
}

/** 只交付实测数值。未知、仅估值或没有任何实测值时待核对，结算前再逐一核对所有预留单位。 */
export function measuredMapOf(detail: UnifiedUsageDetail): Record<string, number> | null {
  if (unmeasuredUnitOf(detail) !== null) return null
  const measured: Record<string, number> = {}
  for (const total of detail.totals) {
    if (total.measured !== null) measured[total.unit] = total.measured
  }
  return Object.keys(measured).length > 0 ? measured : null
}
