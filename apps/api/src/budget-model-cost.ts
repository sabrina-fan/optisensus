import { errorCode } from './budgeted-call-errors.js'
import { FEE_UNIT, legacyMicros } from './budget-cny.js'
import type { BudgetReservationRecord } from './budget-records.js'
import type { UsageDetailReader, UsageReference } from './budgeted-call-types.js'
import type { UnifiedUsageDetail } from './unified-usage.js'

// 只替换本次结算的费用依据。原用量、Token 和时长以及各自的回执均保持不变。
async function modelSettlementBasis(
  detail: UnifiedUsageDetail,
  reference: UsageReference,
  reservations: readonly BudgetReservationRecord[],
  read: UsageDetailReader,
): Promise<UnifiedUsageDetail | string> {
  const fee = reservations.find((row) => row.unit === FEE_UNIT && row.feeCurrency === 'CNY')
  if (!fee) return detail
  const id = reference.modelInvocationId ?? fee.metadata?.modelInvocationId
  if (!id && detail.subjectKind !== 'model_invocation') return detail
  if (detail.subjectKind !== 'model_invocation' || id !== detail.subjectId) return 'usage_reference_mismatch'
  if (detail.state !== 'settled') return detail
  if (!read.readCost) return 'model_cost_unavailable'
  return confirmedBasis(detail, fee, read.readCost)
}

async function confirmedBasis(
  detail: UnifiedUsageDetail,
  fee: BudgetReservationRecord,
  readCost: NonNullable<UsageDetailReader['readCost']>,
): Promise<UnifiedUsageDetail | string> {
  const cost = await readCost(detail.usageId)
  if (
    cost.subjectId !== detail.subjectId ||
    cost.usageId !== detail.usageId ||
    cost.subjectKind !== detail.subjectKind
  )
    return 'usage_reference_mismatch'
  const version = fee.metadata?.modelPriceVersion
  if (version !== undefined && version !== cost.priceVersion) return 'model_price_mismatch'
  if (cost.state !== 'confirmed' || !cost.chargedCny) return 'model_cost_unconfirmed'
  if (fee.multiplierNumerator !== fee.multiplierDenominator) return 'model_cost_multiplier_conflict'
  const measured = legacyMicros(cost.chargedCny, undefined)
  const others = detail.totals.filter((row) => row.unit !== FEE_UNIT)
  return { ...detail, totals: [...others, { unit: FEE_UNIT, measured, estimated: null, unknownCount: 0 }] }
}

export async function settlementBasis(
  reference: UsageReference & { usageId: string },
  reservations: readonly BudgetReservationRecord[],
  read: UsageDetailReader | undefined,
) {
  if (!read) return 'usage_detail_unavailable:reader_missing'
  try {
    const detail = await read(reference.usageId)
    if (detail.usageId !== reference.usageId) return 'usage_reference_mismatch'
    return await modelSettlementBasis(detail, reference, reservations, read)
  } catch (error) {
    return 'usage_detail_unavailable:' + errorCode(error)
  }
}
