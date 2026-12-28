import { AccessError, accessFail } from './access-policy.js'
import { ModelConfigRejected } from './model-config-rejected.js'
import { TaskError } from './task-policy.js'
import type { UnifiedUsageState } from './unified-usage.js'

const BUDGET_FAILURE_CODES = new Set([
  'PRICING_RULE_MISSING',
  'PRICING_RULE_CHANGED',
  'BUDGET_ACCOUNT_MISSING',
  'BUDGET_EXCEEDED',
  'BUDGET_CONFLICT',
  'BUDGET_LIMIT_BELOW_USED',
  'BUDGET_ACCOUNT_INCONSISTENT',
  'LEDGER_IDEMPOTENCY_CONFLICT',
])

export function mapBudgetError(error: unknown): never {
  if (error instanceof AccessError) throw error
  if (error instanceof TaskError) {
    const status = BUDGET_FAILURE_CODES.has(error.code) ? 409 : 503
    accessFail(error.code, error.message, status, error.code.toLowerCase())
  }
  accessFail('BUDGET_UNAVAILABLE', '预算服务暂不可用，请稍后重试', 503, 'budget_unavailable')
}

export function isDefiniteRejection(error: unknown): boolean {
  if (error instanceof ModelConfigRejected) return true
  if (!(error instanceof AccessError)) return false
  if (error.code.startsWith('PLATFORM_')) return false
  // Only pre-admission failures prove that no invocation or usage was created.
  if (error.status === 409)
    return [
      'MODEL_CONFIG_CHANGED',
      'PRICE_CHANGED',
      'PRICE_NOT_FOUND',
      'ACCOUNT_NOT_FOUND',
      'INSUFFICIENT_FUNDS',
    ].includes(error.code)
  return [400, 401, 403, 404, 422].includes(error.status)
}

export function errorCode(error: unknown): string {
  if (error instanceof AccessError) return error.code.toLowerCase()
  if (error instanceof TaskError) return error.code.toLowerCase()
  return 'unknown'
}

export function terminalReviewReason(state: UnifiedUsageState): string {
  if (state === 'unknown') return 'platform_usage_unknown'
  if (state === 'reserved') return 'platform_usage_still_reserved'
  return `platform_usage_${state}`
}
