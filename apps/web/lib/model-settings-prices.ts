import { readCny } from './cny.ts'
import { asRecord } from './identity-client.ts'

export const units = {
  request: '请求',
  total_tokens: '总 Token',
  input_tokens: '输入 Token',
  output_tokens: '输出 Token',
  characters: '字符',
  audio_ms: '音频毫秒',
}
export const inputs = { text: '文本', video: '视频', image: '图片', audio: '音频' }
export const bases = { request: '每次请求', second: '每秒' }
export const pricesPath = '/v1/platform/models/admin/prices'

function choice<T extends object>(options: T, value: unknown): value is keyof T {
  return typeof value === 'string' && Object.hasOwn(options, value)
}
function count(value: unknown, min = 1): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= 2147483647
}
function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}
function terms(row: Record<string, unknown>) {
  const { unit, perUnits, minimumUnits, estimateUnits, estimateBasis } = row
  const amount = readCny(row.unitPriceCny, undefined)
  if (
    !choice(units, unit) ||
    !choice(bases, estimateBasis) ||
    !count(perUnits) ||
    !count(minimumUnits, 0) ||
    !count(estimateUnits) ||
    !amount
  )
    return undefined
  return { unit, perUnits, minimumUnits, estimateUnits, estimateBasis, amount: amount.amount }
}
function dimensions(row: Record<string, unknown>) {
  const { channel, modelId, priceVersion, resolution, inputType } = row
  if (
    !text(channel) ||
    !text(modelId) ||
    !text(priceVersion) ||
    !text(resolution) ||
    !choice(inputs, inputType)
  )
    return undefined
  return { channel, modelId, priceVersion, resolution, inputType }
}
function version(value: unknown) {
  const row = asRecord(value)
  if (!row) return undefined
  const scope = dimensions(row)
  const billing = terms(row)
  const { effectiveAt, priceSource, enabled } = row
  if (
    !scope ||
    !billing ||
    !text(effectiveAt) ||
    !Number.isFinite(Date.parse(effectiveAt)) ||
    (priceSource !== 'provider' && priceSource !== 'admin') ||
    typeof enabled !== 'boolean'
  )
    return undefined
  return { ...scope, ...billing, effectiveAt, priceSource, enabled }
}
function priceRows(items: unknown[]) {
  const prices = []
  for (const item of items) {
    const price = version(item)
    if (!price) return undefined
    prices.push(price)
  }
  return prices
}
export function parsePriceHistory(value: unknown, profileKey: string) {
  const row = asRecord(value)
  if (
    row?.status !== 'ok' ||
    row.profileKey !== profileKey ||
    !count(row.profileVersion) ||
    !text(row.channel) ||
    !text(row.modelId) ||
    !Array.isArray(row.prices)
  )
    return undefined
  const limit = readCny(row.limitCny, undefined)
  if (limit === undefined) return undefined
  const prices = priceRows(row.prices)
  if (!prices) return undefined
  return {
    profileKey,
    profileVersion: row.profileVersion,
    modelId: row.modelId,
    channel: row.channel,
    limit,
    prices,
  }
}
export type PriceHistory = NonNullable<ReturnType<typeof parsePriceHistory>>
export type PriceVersion = PriceHistory['prices'][number]
