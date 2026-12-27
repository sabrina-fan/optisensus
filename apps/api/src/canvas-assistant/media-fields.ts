import type { ModelAuthorizationView } from '../mp-005-views.js'
import { isIdentifier } from '../access-policy.js'
import { isRecord } from '../mp-005-contract.js'
import { assistantFail } from './errors.js'
export function invalidMedia(): never {
  return assistantFail('ASSISTANT_TOOL_ARGUMENTS_INVALID', '媒体参数不合法或尚不支持')
}
export function deniedMedia(): never {
  return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '媒体来源不在当前授权范围')
}
export function fields(value: unknown, keys: string[]) {
  if (!isRecord(value) || Object.keys(value).some((k) => !keys.includes(k))) return invalidMedia()
  return value
}
export function identifier(value: unknown) {
  if (!isIdentifier(value)) return invalidMedia()
  return value
}

export function authorized(auth: ModelAuthorizationView) {
  return (
    auth.authorized &&
    auth.state === 'active' &&
    (auth.expiresAt === null || Date.parse(auth.expiresAt) > Date.now())
  )
}
