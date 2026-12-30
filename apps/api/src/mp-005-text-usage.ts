import { isRecord } from './mp-005-contract-base.ts'
import { parseCny } from './cny.ts'

type Counts = { inputTokens?: number; outputTokens?: number; totalTokens?: number }
type RateCard = {
  tariffVersion: string
  tariffBand: 'peak' | 'off_peak'
  inputRateCny: string
  cacheRateCny: string
  outputRateCny: string
}
export type TextDetails = Partial<RateCard> & {
  meteredAt: string
  cachedInputTokens?: number
  uncachedInputTokens?: number
  reasoningTokens?: number
  nonReasoningOutputTokens?: number
  calculatedFeeCny?: string
}

const rates = ['tariffVersion', 'tariffBand', 'inputRateCny', 'cacheRateCny', 'outputRateCny']
const keys = new Set([
  'meteredAt',
  'cachedInputTokens',
  'uncachedInputTokens',
  'reasoningTokens',
  'nonReasoningOutputTokens',
  'calculatedFeeCny',
  ...rates,
])

function amount(value: unknown): value is string {
  return typeof value === 'string' && /^(?:0|[1-9]\d{0,11})\.\d{6}$/u.test(value)
}
function number(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0)
}
function split(a: unknown, b: unknown, total?: number) {
  return (a === undefined && b === undefined) || (number(a) && number(b) && a + b === total)
}
function priceCard(detail: Record<string, unknown>): detail is RateCard & Record<string, unknown> {
  return (
    typeof detail.tariffVersion === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/u.test(detail.tariffVersion) &&
    (detail.tariffBand === 'peak' || detail.tariffBand === 'off_peak') &&
    [detail.inputRateCny, detail.cacheRateCny, detail.outputRateCny].every(amount)
  )
}

function feeMatches(d: Record<string, unknown>, output: number | undefined) {
  if (!priceCard(d)) return false
  if (d.calculatedFeeCny === undefined) return true
  if (
    !amount(d.calculatedFeeCny) ||
    !number(output) ||
    !number(d.cachedInputTokens) ||
    !number(d.uncachedInputTokens)
  )
    return false
  const micros = (amount: string) => parseCny({ currency: 'CNY', amount })
  const sum =
    BigInt(d.cachedInputTokens) * micros(d.cacheRateCny) +
    BigInt(d.uncachedInputTokens) * micros(d.inputRateCny) +
    BigInt(output) * micros(d.outputRateCny)
  return (sum + 500000n) / 1000000n === micros(d.calculatedFeeCny)
}

export function validTextDetails(value: unknown, counts: Counts): value is TextDetails {
  if (!isRecord(value) || Object.keys(value).some((key) => !keys.has(key))) return false
  const { meteredAt, cachedInputTokens, uncachedInputTokens, reasoningTokens, nonReasoningOutputTokens } =
    value
  const { inputTokens, outputTokens, totalTokens } = counts
  if (
    typeof meteredAt !== 'string' ||
    !Number.isFinite(Date.parse(meteredAt)) ||
    new Date(meteredAt).toISOString() !== meteredAt
  )
    return false
  if (!coherentTotals(inputTokens, outputTokens, totalTokens)) return false
  if (
    !split(cachedInputTokens, uncachedInputTokens, inputTokens) ||
    !split(reasoningTokens, nonReasoningOutputTokens, outputTokens)
  )
    return false
  return (
    ![...rates, 'calculatedFeeCny'].some((k) => Object.hasOwn(value, k)) || feeMatches(value, outputTokens)
  )
}

function coherentTotals(input?: number, output?: number, total?: number) {
  return input === undefined || output === undefined || total === undefined || input + output === total
}
