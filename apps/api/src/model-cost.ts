import { formatCny, parseCny, type Cny } from './cny.js'
import { responseInvalid } from './model-gateway-http.js'

export type ModelCost = {
  usageId: string
  subjectKind: 'model_invocation'
  subjectId: string
  state: 'pending' | 'confirmed' | 'conflict'
  estimatedCny: Cny | null
  calculatedCny: Cny | null
  chargedCny: Cny | null
  priceVersion: string | null
}

function costAmount(value: unknown): Cny | null {
  if (value === null) return null
  try {
    const exact = formatCny(parseCny(value))
    if (exact.amount === (value as Cny).amount) return exact
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
  }
  return responseInvalid()
}

function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return responseInvalid()
  return value
}

function record(value: unknown) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return responseInvalid()
  return value as Record<string, unknown>
}

export type ModelQuote = { priceVersion: string; estimatedCny: Cny }

export function readModelQuote(payload: unknown, traceId: string, version: string): ModelQuote {
  const row = record(payload)
  if (row.traceId !== traceId || row.contractVersion !== version) return responseInvalid()
  const quote = record(row.quote)
  const estimatedCny = costAmount(quote.estimatedCny)
  if (estimatedCny === null) return responseInvalid()
  return { estimatedCny, priceVersion: text(quote.priceVersion) }
}

export function readModelCost(payload: unknown, usageId: string): ModelCost {
  const row = record(payload)
  if (row.usageId !== usageId || row.subjectKind !== 'model_invocation') return responseInvalid()
  const state = row.state
  if (state !== 'pending' && state !== 'confirmed' && state !== 'conflict') return responseInvalid()
  const chargedCny = costAmount(row.chargedCny)
  if ((state === 'confirmed') !== (chargedCny !== null)) return responseInvalid()
  return {
    usageId,
    subjectKind: row.subjectKind,
    subjectId: text(row.subjectId),
    state,
    estimatedCny: costAmount(row.estimatedCny),
    calculatedCny: costAmount(row.calculatedCny),
    chargedCny,
    priceVersion: row.priceVersion === null ? null : text(row.priceVersion),
  }
}
