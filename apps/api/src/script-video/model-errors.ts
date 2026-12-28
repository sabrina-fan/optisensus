import { AccessError } from '../access-policy.js'
export class ModelTaskError extends Error {
  readonly code: string
  readonly invocationId: string | undefined

  constructor(code: string, message: string, invocationId?: string) {
    super(message)
    this.name = 'ModelTaskError'
    this.code = code
    this.invocationId = invocationId
  }
}

export const CANCELLED = 'SCRIPT_VIDEO_CANCELLED'
export const RECEIPT_UNKNOWN = 'SCRIPT_VIDEO_RECEIPT_UNKNOWN'

export function unknownReceipt(id?: string) {
  return new ModelTaskError(RECEIPT_UNKNOWN, '模型回执待核对，重试只查询原单', id)
}

export function uncertain(error: unknown) {
  return (
    error instanceof AccessError &&
    ['PLATFORM_UNAVAILABLE', 'PLATFORM_RESPONSE_INVALID', 'MODEL_PROVIDER_UNAVAILABLE'].includes(error.code)
  )
}
