import { accessFail } from './access-policy.js'

export const PLATFORM_CONTENT_TYPE_NOT_ALLOWED = 'PLATFORM_CONTENT_TYPE_NOT_ALLOWED' as const

export function platformProblemCode(payload: unknown, path?: string): string | undefined {
  if (typeof payload !== 'object' || !payload || Array.isArray(payload) || !('code' in payload)) return
  const { code } = payload
  // 用量不存在和当前身份不可见共用 NOT_FOUND。查原单时不能据此判定可以重发。
  if (code === 'NOT_FOUND' && path?.startsWith('/v1/usage/')) return 'USAGE_NOT_FOUND'
  return typeof code === 'string' ? code : undefined
}

export function failPlatformContentTypeIfDenied(status: number, code: string | undefined): void {
  if (status === 415 && code === 'CONTENT_TYPE_NOT_ALLOWED') {
    accessFail(
      PLATFORM_CONTENT_TYPE_NOT_ALLOWED,
      '中台不支持该内容类型',
      415,
      'platform_content_type_not_allowed',
    )
  }
}
