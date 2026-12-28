import { isDeepStrictEqual } from 'node:util'
import { legacyMicros } from '../budget-cny.ts'
import type { PlatformCaller } from '../platform-assets.client.ts'
import type { JmBudgetRequestRecord, CostSnapshot } from './budget-types.ts'
import { isRecord } from '../mp-005-contract-base.ts'

export type QuotedRequest = Pick<
  JmBudgetRequestRecord,
  'priceSource' | 'feeCurrency' | 'expectedPriceVersion' | 'estimatedAmount' | 'idempotencyKey'
>
export type CostReader = {
  getUsageCost?: (caller: PlatformCaller, usageId: string, trace: string) => Promise<unknown>
}

function amount(value: unknown) {
  if (value === undefined) throw new RangeError('缺少费用字段')
  return legacyMicros(value, undefined)
}

function snapshot(data: Record<string, unknown>): CostSnapshot {
  const { state, priceVersion } = data
  if (state !== 'pending' && state !== 'confirmed' && state !== 'conflict')
    throw new RangeError('费用状态无效')
  if (priceVersion !== null && typeof priceVersion !== 'string') throw new RangeError('价目版本无效')
  const calculated = amount(data.calculatedCny)
  const charged = amount(data.chargedCny)
  if ((state === 'confirmed') !== (charged !== null)) throw new RangeError('实扣与费用状态不一致')
  const refunded = refundAmount(data, charged)
  return { state, priceVersion, calculated, charged, ...(refunded && { refunded }) }
}

export async function costAction(
  deps: { models: CostReader; traceId: string },
  caller: PlatformCaller,
  input: {
    invocationId: string
    usageId: string
    providerRequestId: string
    request: QuotedRequest | undefined
  },
) {
  const { invocationId, usageId, providerRequestId, request } = input
  const refs = { executionId: providerRequestId, usageId, providerRequestId }
  const review = { kind: 'review' as const, ...refs }
  try {
    const data = await deps.models.getUsageCost?.(caller, usageId, deps.traceId)
    if (!data) return { ...review, reason: 'platform_usage_cost_unavailable' }
    if (!sameUsage(data, usageId, invocationId))
      return { kind: 'review' as const, reason: 'usage_reference_mismatch' }
    const cost = snapshot(data)
    if (
      (request?.priceSource && request.priceSource !== data.priceSource) ||
      !verifiedPrice(request, cost, amount(data.estimatedCny))
    )
      return { ...review, reason: 'platform_usage_cost_price_mismatch' }
    if (cost.state !== 'confirmed') return { ...review, cost, reason: 'platform_usage_cost_' + cost.state }
    return { kind: 'settle' as const, ...refs, cost, measuredFeeMicros: cost.charged }
  } catch {
    return { ...review, reason: 'platform_usage_cost_unavailable' }
  }
}

function verifiedPrice(req: QuotedRequest | undefined, cost: CostSnapshot, estimate: number | null) {
  if (!req || !matchesQuote(req, cost)) return false
  if (req.priceSource === 'unknown') return estimate === null
  return estimate === req.estimatedAmount || (!req.priceSource && estimate === null)
}
function matchesQuote(req: QuotedRequest, cost: CostSnapshot) {
  return (
    req.feeCurrency === 'CNY' && !!req.expectedPriceVersion && req.expectedPriceVersion === cost.priceVersion
  )
}
export function invalidCharge(
  req: JmBudgetRequestRecord,
  input: { cost?: CostSnapshot; measuredFeeMicros: number | null },
) {
  if (req.feeCurrency !== 'CNY') return !!input.cost
  const cost = input.cost
  return (
    !cost ||
    !matchesQuote(req, cost) ||
    cost.state !== 'confirmed' ||
    cost.charged === null ||
    cost.charged !== input.measuredFeeMicros
  )
}

function sameUsage(data: unknown, usageId: string, invocationId: string): data is Record<string, unknown> {
  return (
    isRecord(data) &&
    data.usageId === usageId &&
    data.subjectKind === 'model_invocation' &&
    data.subjectId === invocationId
  )
}

export function originalRequest(
  task: { budgetRequests?: QuotedRequest[] },
  record: { budgetRequestKey?: string },
) {
  return task.budgetRequests?.find((r) => r.idempotencyKey === record.budgetRequestKey)
}
export function sameSettledInput(
  req: JmBudgetRequestRecord,
  input: { executionId: string; usageId: string; measuredFeeMicros: number | null; cost?: CostSnapshot },
): boolean {
  return (
    req.executionId === input.executionId &&
    req.usageId === input.usageId &&
    req.measuredQuantity === input.measuredFeeMicros &&
    isDeepStrictEqual(req.cost, input.cost)
  )
}

function refundAmount(data: Record<string, unknown>, charged: number | null) {
  const refunded = data.refundedCny === undefined ? 0 : amount(data.refundedCny)
  if (refunded === null || refunded > (charged ?? 0)) throw new RangeError('退款金额无效')
  return refunded
}
