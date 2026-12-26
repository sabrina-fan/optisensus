import { AccessError } from '../access-policy.ts'
import { isDefiniteRejection } from '../budgeted-call-errors.ts'
import { JmError } from './errors.ts'

export type { BudgetAction } from './budget-receipt.ts'

// 平台确认供应商已明确拒绝且未接受调用时才可释放；其余非确定 4xx 异常按结果未知处理。
const DEFINITE_PROVIDER_REJECTION_CODES = new Set(['MODEL_PROVIDER_REJECTED'])

export function errorInfo(error: unknown): { code: string; message: string } {
  if (error instanceof JmError) {
    return { code: error.code, message: error.message.length > 0 ? error.message : error.code }
  }
  if (error instanceof AccessError) {
    return { code: error.code, message: error.message.length > 0 ? error.message : error.code }
  }
  if (error instanceof Error) {
    return { code: 'MODEL_GATEWAY_ERROR', message: error.message.length > 0 ? error.message : '模型调用失败' }
  }
  return { code: 'MODEL_GATEWAY_ERROR', message: '模型调用失败' }
}

export function isUncertainError(error: unknown): boolean {
  if (isDefiniteRejection(error)) return false
  if (error instanceof AccessError && DEFINITE_PROVIDER_REJECTION_CODES.has(error.code)) return false
  return true
}
