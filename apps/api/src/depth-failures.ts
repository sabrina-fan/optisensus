import { accessFail, type AccessError } from './access-policy.js'
import { DepthDomainError } from './depth/errors.js'
import type { DepthJobError } from './depth-store-types.js'

const MESSAGES: Readonly<Record<string, string>> = {
  MODEL_DEPTH_UNSUPPORTED: '模型供应商不支持逐帧深度输出',
  MODEL_DEPTH_FRAMES_INVALID: '模型返回的深度帧缺失或不完整，未生成轨迹与回写',
  MODEL_DEPTH_OUTPUT_INVALID: '模型深度输出不符合规格，未生成轨迹与回写',
  MODEL_INVALID_PARAMETERS: '模型参数不合法',
  MODEL_ACCESS_DENIED: '无权使用该模型',
  MODEL_PROFILE_DISABLED: '模型已停用',
  MODEL_AUTHORIZATION_REVOKED: '模型授权已撤销',
  MODEL_AUTHORIZATION_EXPIRED: '模型授权已过期',
  MODEL_CREDENTIAL_MISSING: '模型凭据不可用',
  MODEL_CREDENTIAL_REVOKED: '模型凭据已撤销',
  MODEL_PROFILE_NOT_FOUND: '模型配置不存在',
  MODEL_PROVIDER_REJECTED: '模型供应商拒绝了请求',
  MODEL_PROVIDER_UNAVAILABLE: '模型供应商暂不可用，请稍后重试',
  MODEL_RATE_LIMITED: '模型调用过于频繁，请稍后重试',
  MODEL_CANCEL_UNSUPPORTED: '模型供应商不支持取消',
  MODEL_INVOCATION_CANCELLED: '模型调用已取消，未生成轨迹与回写',
  MODEL_INVOCATION_INCOMPLETE: '模型调用未完成，未生成轨迹与回写',
  MODEL_INVOCATION_NOT_FOUND: '模型调用不存在，未生成轨迹与回写',
}

function platformErrorMessage(code: string): string {
  return MESSAGES[code] ?? '模型调用失败，未生成完整轨迹与回写'
}

export function invocationFailure(code: string, reason: string, message?: string): DepthJobError {
  return {
    code,
    message: message ?? platformErrorMessage(code),
    reason,
  }
}

export function depthJobErrorOf(error: DepthDomainError | AccessError, reason: string): DepthJobError {
  if (error instanceof DepthDomainError) {
    return {
      code: error.code,
      message: error.message,
      reason: error.code.toLowerCase(),
      status: error.status,
    }
  }
  return {
    code: error.code,
    message: error.message,
    reason: error.reason ?? reason,
    status: error.status,
  }
}

function rethrowDepthAccess(error: unknown): never {
  if (error instanceof DepthDomainError) {
    accessFail(error.code, error.message, error.status, error.code.toLowerCase())
  }
  throw error
}

export async function runDepth<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action()
  } catch (error) {
    return rethrowDepthAccess(error)
  }
}
