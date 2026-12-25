import { accessFail } from './access-policy.js'

export const PLATFORM_CONTENT_TYPE_NOT_ALLOWED = 'PLATFORM_CONTENT_TYPE_NOT_ALLOWED' as const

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
