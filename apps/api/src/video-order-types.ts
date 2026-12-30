import type { TaskScope } from './task-records.js'
import type { PriceSource } from './model-cost.js'

export type VideoOwner = { scope: TaskScope; userId: string }
export type VideoIntent = VideoOwner & {
  kind: 'video'
  count?: number
  resolution?: string
  operation: string
  idempotencyKey: string
  taskId: string
  keyDigest: string
  requestDigest: string
  inputDigest: string
  profileKey: string
  model: string
  configVersion: number
}
export type VideoPrice = VideoIntent & {
  provider: string
  priceVersion: string
  source: PriceSource | null
  estimate: number | null
}
export type VideoProof = VideoPrice & {
  meterOnly?: true
  accountId: string
  entitlementId: string
  pricingRuleId: string
}
export type VideoOrder = VideoProof & {
  calculatedCny?: import('./cny.js').Cny | null
  usage?: import('./mp-005-views.js').ModelUsageView
  attemptId: string
  state: 'submitting' | 'accepted' | 'confirmed' | 'rejected'
  review: string | null
  reservationId: string | null
  invocationId?: string
  credentialAlias?: string
  providerRequestId?: string
  usageId?: string
  invocationStatus?: string
  statusReason?: 'JIMENG_NEED_LOGIN'
  gross: number | null
  refunded: number
  overBudget?: boolean
  balanceBefore?: number
}
