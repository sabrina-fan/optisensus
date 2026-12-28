type JmBudgetRequestStatus = 'reserved' | 'review_required' | 'settled' | 'released' | 'cancelled'

export type CostSnapshot = {
  refunded?: number
  state: 'pending' | 'confirmed' | 'conflict'
  calculated: number | null
  charged: number | null
  priceVersion: string | null
}
export type JmBudgetRequestMetadata = {
  feeCurrency?: 'CNY' | null
  expectedPriceVersion?: string
  priceSource?: import('../model-cost.ts').PriceSource
  unheldAccountId?: string
  journalRevision?: number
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

export type TrustedSettleInput = {
  readonly cost?: CostSnapshot
  readonly executionId: string
  readonly usageId: string
  readonly measuredFeeMicros: number | null
  readonly providerRequestId?: string | null | undefined
}

export type TrustedReleaseInput = {
  readonly releaseKind: 'released' | 'cancelled'
  readonly usageId?: string | null
  readonly reason: string
  readonly providerRequestId?: string | null | undefined
}

export type TrustedReviewInput = {
  readonly cost?: CostSnapshot
  readonly reason: string
  readonly executionId?: string | null | undefined
  readonly usageId?: string | null | undefined
  readonly providerRequestId?: string | null | undefined
}

export type EffectiveReview = {
  readonly reason: string
  readonly desiredExecutionId: string | null
  readonly desiredUsageId: string | null
  readonly desiredProviderRequestId: string | null
  readonly bindExecutionId: string | null
  readonly bindUsageId: string | null
  readonly patchProvider: string | null
}
