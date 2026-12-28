import { formatCny, parseCny } from './cny.js'
import {
  hasExactKeys,
  isRecord,
  MP005_GENERATION_RESOLUTION,
  MP005_PATTERNS,
  matchesPattern,
} from './mp-005-contract-base.js'
import { parseEnvelope } from './mp-005-views.js'

const fields = [
  'modelId',
  'priceVersion',
  'resolution',
  'inputType',
  'unit',
  'perUnits',
  'minimumUnits',
  'estimateUnits',
  'estimateBasis',
  'unitPriceCny',
  'enabled',
  'effectiveAt',
]
const channel = /^[a-z][a-z0-9-]{0,31}\/[A-Za-z0-9._:-]{1,128}$/u
function integer(value: unknown, min = 1): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= 2147483647
}
function money(value: unknown) {
  try {
    return formatCny(parseCny(value))
  } catch {
    return undefined
  }
}
function timestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length === 24 &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  )
}
function key(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value &&
    !value.includes('\0')
  )
}
function terms(row: Record<string, unknown>) {
  const { unit, perUnits, minimumUnits, estimateUnits, estimateBasis } = row
  const unitPriceCny = money(row.unitPriceCny)
  if (
    !matchesPattern(unit, /^(request|total_tokens|input_tokens|output_tokens|characters|audio_ms)$/u) ||
    !integer(perUnits) ||
    !integer(minimumUnits, 0) ||
    !integer(estimateUnits) ||
    (estimateBasis !== 'request' && estimateBasis !== 'second') ||
    !unitPriceCny
  )
    return undefined
  return { unit, perUnits, minimumUnits, estimateUnits, estimateBasis, unitPriceCny }
}
function details(row: Record<string, unknown>) {
  const { modelId, priceVersion, resolution, inputType, enabled, effectiveAt } = row
  const billing = terms(row)
  if (
    !billing ||
    !matchesPattern(modelId, MP005_PATTERNS.modelId) ||
    !key(priceVersion) ||
    !key(resolution) ||
    !matchesPattern(inputType, /^(text|image|video|audio)$/u) ||
    typeof enabled !== 'boolean' ||
    !timestamp(effectiveAt)
  )
    return undefined
  return { ...billing, modelId, priceVersion, resolution, inputType, enabled, effectiveAt }
}
function validVersion(price: { priceVersion: string; resolution: string }) {
  return (
    MP005_PATTERNS.profileKey.test(price.priceVersion) &&
    !price.priceVersion.startsWith('unpriced-') &&
    (price.resolution === 'default' || MP005_GENERATION_RESOLUTION.test(price.resolution))
  )
}
export function parseEstimate(value: unknown) {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [...fields, 'profileKey', 'expectedProfileVersion', 'limitCny'])
  )
    return undefined
  const price = details(value)
  const limitCny = money(value.limitCny)
  if (
    !price ||
    !limitCny ||
    !matchesPattern(value.profileKey, MP005_PATTERNS.profileKey) ||
    !integer(value.expectedProfileVersion) ||
    !validVersion(price)
  )
    return undefined
  return {
    ...price,
    profileKey: value.profileKey,
    expectedProfileVersion: value.expectedProfileVersion,
    limitCny,
    priceSource: 'admin' as const,
  }
}
export type Estimate = NonNullable<ReturnType<typeof parseEstimate>>

export function priceHistory(value: unknown, profileKey: string) {
  const data = parseEnvelope(value)
  if (
    !data ||
    data.profileKey !== profileKey ||
    !integer(data.profileVersion) ||
    !matchesPattern(data.channel, channel) ||
    !matchesPattern(data.modelId, MP005_PATTERNS.modelId) ||
    !Array.isArray(data.prices)
  )
    return undefined
  const limitCny = data.limitCny === null ? null : money(data.limitCny)
  if (limitCny === undefined) return undefined
  const prices = historyRows(data.prices)
  if (!prices) return undefined
  return {
    profileKey,
    profileVersion: data.profileVersion,
    channel: data.channel,
    modelId: data.modelId,
    limitCny,
    prices,
  }
}

function historyRows(rows: unknown[]) {
  const prices = []
  for (const item of rows) {
    if (
      !isRecord(item) ||
      !matchesPattern(item.channel, channel) ||
      (item.priceSource !== 'admin' && item.priceSource !== 'provider')
    )
      return undefined
    const price = details(item)
    if (!price) return undefined
    prices.push({ ...price, channel: item.channel, priceSource: item.priceSource })
  }
  return prices
}
