import { asRecord } from './identity-client.ts'
import { readCny } from './cny.ts'
import type { ModelUsage } from './model-settings-types.ts'

function counter(key: string): key is Exclude<keyof ModelUsage, 'providerFeeCny'> {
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
  const usage: ModelUsage = {}
  for (const [key, field] of Object.entries(row)) {
    // Raw credits are independent observations, never a CNY counter.
    if (key === 'creditCount' && typeof field === 'number' && Number.isFinite(field)) continue
    if (key === 'creditSource' && field === 'jimeng.credit_count') continue
    if (key === 'creditToProviderFeeMicros' && validCounter(field) && field > 0) continue
    if (key === 'providerFeeCny') {
      const cny = providerFee(field, row.providerFeeMicros)
      if (cny === undefined) return undefined
      usage.providerFeeCny = cny
      continue
    }
    if (!counter(key) || !validCounter(field)) return undefined
    if (key === 'providerFeeMicros' && row.providerFeeCny === null) continue
    usage[key] = field
  }
  return usage
}
