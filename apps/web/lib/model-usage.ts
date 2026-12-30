import { asRecord } from './identity-client.ts'
import { readCny } from './cny.ts'
import type { ModelUsage, TextUsage } from './model-settings-types.ts'

function counter(key: string): key is Exclude<keyof ModelUsage, 'providerFeeCny' | 'textDetails'> {
  return (
    key === 'inputTokens' ||
    key === 'outputTokens' ||
    key === 'totalTokens' ||
    key === 'audioMs' ||
    key === 'providerFeeMicros'
  )
}

function validCounter(field: unknown): field is number {
  return typeof field === 'number' && Number.isSafeInteger(field) && field >= 0 && !Object.is(field, -0)
}

function providerFee(field: unknown, micros: unknown) {
  if (field === undefined || field === null) return field
  return readCny(field, micros)
}

export function parseModelUsage(value: unknown): ModelUsage | null | undefined {
  if (value === null) return null
  const row = asRecord(value)
  if (!row) return undefined
  const usage = readCounters(row)
  if (!usage) return undefined
  if (Object.hasOwn(row, 'textDetails')) {
    if (!validDetails(row.textDetails, usage)) return undefined
    usage.textDetails = row.textDetails
  }
  return usage
}

function readCounters(row: Record<string, unknown>) {
  const usage: ModelUsage = {}
  for (const [key, field] of Object.entries(row)) {
    if (key === 'textDetails') continue
    if (creditObservation(key, field)) continue
    if (key === 'providerFeeCny') {
      const cny = providerFee(field, row.providerFeeMicros)
      if (cny === undefined) return undefined
      usage.providerFeeCny = cny
      continue
    }
    if (!counter(key) || !validCounter(field)) return undefined
    if (ignoredFee(key, row.providerFeeCny)) continue
    usage[key] = field
  }
  return usage
}

const rateKeys = ['tariffBand', 'tariffVersion', 'inputRateCny', 'cacheRateCny', 'outputRateCny']
const textKeys = new Set([
  'meteredAt',
  'cachedInputTokens',
  'uncachedInputTokens',
  'reasoningTokens',
  'nonReasoningOutputTokens',
  'calculatedFeeCny',
  ...rateKeys,
])
function parts(a: unknown, b: unknown, n?: number) {
  return (a === undefined && b === undefined) || (validCounter(a) && validCounter(b) && a + b === n)
}
function decimal(raw: unknown) {
  return typeof raw === 'string' && /^(0|[1-9][0-9]{0,11})[.][0-9]{6}$/u.test(raw)
}
function validMeteringDate(value: unknown) {
  return (
    typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
  )
}
function validDetails(raw: unknown, usage: ModelUsage): raw is TextUsage {
  const d = asRecord(raw)
  if (!d || Object.keys(d).some((key) => !textKeys.has(key)) || !validMeteringDate(d.meteredAt)) return false
  if (
    !parts(d.cachedInputTokens, d.uncachedInputTokens, usage.inputTokens) ||
    !parts(d.reasoningTokens, d.nonReasoningOutputTokens, usage.outputTokens)
  )
    return false
  return validRate(d, usage.outputTokens)
}

function validRate(d: Record<string, unknown>, outputTokens: number | undefined) {
  if (d.calculatedFeeCny === undefined && rateKeys.every((k) => !(k in d))) return true
  return (
    typeof d.tariffVersion === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/u.test(d.tariffVersion) &&
    ['peak', 'off_peak'].some((band) => band === d.tariffBand) &&
    [d.inputRateCny, d.cacheRateCny, d.outputRateCny].every(decimal) &&
    (d.calculatedFeeCny === undefined ||
      (decimal(d.calculatedFeeCny) && d.cachedInputTokens !== undefined && outputTokens !== undefined))
  )
}

function creditObservation(key: string, field: unknown) {
  // Raw credits are independent observations, never a CNY counter.
  if (key === 'creditCount' && typeof field === 'number' && Number.isFinite(field)) return true
  if (key === 'creditSource' && field === 'jimeng.credit_count') return true
  if (key === 'creditToProviderFeeMicros' && validCounter(field) && field > 0) return true
  return false
}

function ignoredFee(key: string, amount: unknown) {
  return key === 'providerFeeMicros' && amount === null
}
