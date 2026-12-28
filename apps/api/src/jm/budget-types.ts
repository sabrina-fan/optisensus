type JmBudgetRequestStatus = 'reserved' | 'review_required' | 'settled' | 'released' | 'cancelled'

export type CostSnapshot = {
  state: 'pending' | 'confirmed' | 'conflict'
  calculated: number | null
  charged: number | null
  priceVersion: string | null
}
export type JmBudgetRequestMetadata = {
  feeCurrency?: 'CNY' | null
  expectedPriceVersion?: string
  cost?: CostSnapshot
  roundNumber?: number
  idempotencyKey: string
  requestDigest: string
  ledgerTaskKey: string
  reservationId: string | null
  segmentIndex: number
  durationSec: number
  resolution: '480p' | '720p' | '1080p'
  aspectRatio: '9:16'
  mode: 'standard' | 'draft'
  quoteSignature: string
  pricingRuleId: string
  pricingRuleVersion: number
  ratePerSecond: number
  modelProfileKey: string
  modelConfigVersion: number
  modelId: string
  unit: 'provider_fee_micros'
  providerRequestId: string | null
  createdAt: string
}

export type JmBudgetRequestRecord = JmBudgetRequestMetadata & {
  status: JmBudgetRequestStatus
  estimatedAmount: number
  reservedAmount: number
  settledAmount: number
  reversedAmount: number
  measuredQuantity: number | null
  executionId: string | null
  usageId: string | null
  reviewReason: string | null
  releaseReason: string | null
  updatedAt: string
  settledAt: string | null
  releasedAt: string | null
}
