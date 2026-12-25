import { accessFail } from '../access-policy.js'
import type { PlatformReadGrant } from '../platform-assets.client.js'

export function assertReadGrantResponse(input: {
  grant: PlatformReadGrant
  versionId: string
  purpose: 'preview' | 'transfer'
  code: string
}): void {
  const { grant } = input
  if (
    grant.versionId !== input.versionId ||
    grant.purpose !== input.purpose ||
    grant.method !== 'GET' ||
    !Number.isFinite(Date.parse(grant.expiresAt))
  ) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, input.code)
  }
}
