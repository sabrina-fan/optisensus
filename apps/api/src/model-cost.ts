import { formatCny, parseCny, type Cny } from './cny.js'
import { responseInvalid } from './model-gateway-http.js'

export type PriceSource = 'provider' | 'admin' | 'unknown'
function source(value: unknown) {
  if (value === undefined || value === 'provider' || value === 'admin' || value === 'unknown') return value
  return responseInvalid()
}
export type ModelCost = {
  priceSource?: PriceSource
  refundedCny?: Cny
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

export type ModelQuote = { priceVersion: string; estimatedCny: Cny | null; priceSource?: PriceSource }

export function readModelQuote(payload: unknown, traceId: string, version: string): ModelQuote {
  const row = record(payload)
  if (row.traceId !== traceId || row.contractVersion !== version) return responseInvalid()
  const quote = record(row.quote)
  const estimatedCny = costAmount(quote.estimatedCny)
  const priceSource = source(quote.priceSource)
  if ((estimatedCny === null) !== (priceSource === 'unknown')) return responseInvalid()
  return { ...(priceSource && { priceSource }), estimatedCny, priceVersion: text(quote.priceVersion) }
}

export function readModelCost(payload: unknown, usageId: string): ModelCost {
  const row = record(payload)
  if (row.usageId !== usageId || row.subjectKind !== 'model_invocation') return responseInvalid()
  const state = row.state
  if (state !== 'pending' && state !== 'confirmed' && state !== 'conflict') return responseInvalid()
  const chargedCny = costAmount(row.chargedCny)
  if ((state === 'confirmed') !== (chargedCny !== null)) return responseInvalid()
  return {
    ...billingFields(row, chargedCny),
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

function billingFields(
  row: Record<string, unknown>,
  chargedCny: Cny | null,
): Pick<ModelCost, 'priceSource' | 'refundedCny'> {
  const priceSource = source(row.priceSource)
  const refundedCny = row.refundedCny === undefined ? undefined : costAmount(row.refundedCny)
  if (refundedCny === null || (refundedCny && invalidRefund(refundedCny, chargedCny)))
    return responseInvalid()
  if (priceSource && ((priceSource === 'unknown') !== (row.estimatedCny === null) || !row.priceVersion))
    return responseInvalid()
  return {
    ...(priceSource && { priceSource }),
    ...(refundedCny && { refundedCny }),
  }
}
function invalidRefund(refund: Cny, charge: Cny | null) {
  return !charge || parseCny(refund) > parseCny(charge)
}
