export type ModelNotice = { tone: 'ok' | 'error'; text: string }

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message
  return '模型配置操作失败，请稍后重试'
}

export function uniquePurposes(values: readonly string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right))
}

export function invocationStatusLabel(status: string): string {
  if (status === 'pending') return '等待中'
  if (status === 'running') return '执行中'
  if (status === 'succeeded') return '已完成'
  if (status === 'cancelled') return '已取消'
  if (status === 'failed') return '失败'
  return status
}

export function errorCodeLabel(code: string): string {
  if (code === 'MODEL_PROFILE_DISABLED') return '模型已停用'
  if (code === 'MODEL_AUTHORIZATION_REVOKED') return '模型授权已撤销'
  if (code === 'MODEL_AUTHORIZATION_EXPIRED') return '模型授权已过期'
  if (code === 'MODEL_INVALID_PARAMETERS') return '模型参数不合法'
  if (code === 'MODEL_RATE_LIMITED') return '模型调用过于频繁'
  if (code === 'MODEL_PROFILE_NOT_PUBLISHED') return '模型配置尚未发布'
  if (code === 'MODEL_CREDENTIAL_MISSING') return '模型凭据不可用'
  if (code === 'MODEL_CREDENTIAL_REVOKED') return '模型凭据已撤销'
  return code
}
