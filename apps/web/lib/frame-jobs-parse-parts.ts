import { asRecord } from './identity-client.ts'
import type {
  FrameJobErrorInfo,
  FrameJobOutput,
  FrameJobOutboxView,
  FrameJobReservation,
  FrameMapping,
  FrameMediaTime,
  FramePlayerVersion,
} from './frame-jobs-types.ts'

export type Row = Record<string, unknown>

export function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function asNullableString(value: unknown): string | null | undefined {
  if (value === null) return null
  return asString(value)
}

function asNullableNumber(value: unknown): number | null | undefined {
  if (value === null) return null
  return asNumber(value)
}

export function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

export function asObject(value: unknown): Row | undefined {
  const row = asRecord(value)
  return row === undefined ? undefined : row
}

export function parseArray<T>(value: unknown, parseItem: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const result: T[] = []
  for (const item of value) {
    const parsed = parseItem(item)
    if (parsed === undefined) return undefined
    result.push(parsed)
  }
  return result
}

export function parseTime(value: unknown): FrameMediaTime | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const pts = asNumber(row.pts)
  const numerator = asNumber(row.timeBaseNumerator)
  const denominator = asNumber(row.timeBaseDenominator)
  if (pts === undefined || numerator === undefined || denominator === undefined || denominator <= 0) {
    return undefined
  }
  return { pts, timeBaseNumerator: numerator, timeBaseDenominator: denominator }
}

export function parseMapping(value: unknown): FrameMapping | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const version = asString(row.version)
  const numerator = asNumber(row.timeBaseNumerator)
  const denominator = asNumber(row.timeBaseDenominator)
  const frameIndex = asNumber(row.frameIndex)
  const frameStartPts = asNumber(row.frameStartPts)
  const frameEndPts = asNumber(row.frameEndPts)
  if (
    version === undefined ||
    numerator === undefined ||
    denominator === undefined ||
    denominator <= 0 ||
    frameIndex === undefined ||
    frameStartPts === undefined ||
    frameEndPts === undefined ||
    frameEndPts <= frameStartPts
  ) {
    return undefined
  }
  return {
    version,
    timeBaseNumerator: numerator,
    timeBaseDenominator: denominator,
    frameIndex,
    frameStartPts,
    frameEndPts,
  }
}

export function parsePlayerVersion(value: unknown): FramePlayerVersion | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const versionId = asString(row.versionId)
  const fileName = asString(row.fileName)
  const kind = asString(row.kind)
  const marker = asString(row.marker)
  if (versionId === undefined || fileName === undefined || kind === undefined || marker === undefined) {
    return undefined
  }
  return { versionId, fileName, kind, marker }
}

function copyStrings(
  row: Record<string, unknown>,
  target: Record<string, unknown>,
  keys: readonly string[],
): void {
  for (const key of keys) {
    const value = asString(row[key])
    if (value !== undefined) target[key] = value
  }
}

function copyNumbers(
  row: Record<string, unknown>,
  target: Record<string, unknown>,
  keys: readonly string[],
): void {
  for (const key of keys) {
    const value = asNumber(row[key])
    if (value !== undefined) target[key] = value
  }
}

const OUTPUT_STRING_KEYS = ['contentType', 'sha256', 'sourceObjectVersion', 'objectVersion']
const OUTPUT_NUMBER_KEYS = ['byteSize', 'width', 'height']

export function parseOutput(value: unknown): FrameJobOutput | undefined {
  if (value === null) return null
  const row = asRecord(value)
  if (!row) return undefined
  const output: Record<string, unknown> = {}
  copyStrings(row, output, OUTPUT_STRING_KEYS)
  copyNumbers(row, output, OUTPUT_NUMBER_KEYS)
  const actual = parseTime(row.actual)
  if (actual !== undefined) output.actual = actual
  return output as FrameJobOutput
}

export function parseError(value: unknown): FrameJobErrorInfo | undefined {
  if (value === null) return null
  const row = asRecord(value)
  if (!row) return undefined
  const error: NonNullable<FrameJobErrorInfo> = {}
  for (const key of ['code', 'lookupVia', 'nextLookupAt'] as const) {
    const found = asString(row[key])
    if (found !== undefined) error[key] = found
  }
  for (const key of ['lookupAttempts', 'maxLookupAttempts', 'attempt', 'maxAttempts'] as const) {
    const found = asNumber(row[key])
    if (found !== undefined) error[key] = found
  }
  const retryable = asBoolean(row.retryable)
  if (retryable !== undefined) error.retryable = retryable
  return error
}

export function parseReservation(value: unknown): FrameJobReservation | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const parsed = {
    reservationId: asString(row.reservationId),
    model: asString(row.model),
    unit: asString(row.unit),
    status: asString(row.status),
    estimatedAmount: asNumber(row.estimatedAmount),
    measuredQuantity: asNullableNumber(row.measuredQuantity),
    settledAmount: asNumber(row.settledAmount),
    reversedAmount: asNumber(row.reversedAmount),
    releaseReason: asNullableString(row.releaseReason),
    executionId: asNullableString(row.executionId),
    usageId: asNullableString(row.usageId),
  }
  if (Object.values(parsed).includes(undefined)) return undefined
  return parsed as FrameJobReservation
}

export function parseOutbox(value: unknown): FrameJobOutboxView | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const operation = asString(row.operation)
  const status = asString(row.status)
  const attempts = asNumber(row.attempts)
  const nextAttemptAt = asNullableString(row.nextAttemptAt)
  const lastErrorCode = asNullableString(row.lastErrorCode)
  if (
    operation === undefined ||
    status === undefined ||
    attempts === undefined ||
    nextAttemptAt === undefined ||
    lastErrorCode === undefined
  ) {
    return undefined
  }
  return { operation, status, attempts, nextAttemptAt, lastErrorCode }
}
