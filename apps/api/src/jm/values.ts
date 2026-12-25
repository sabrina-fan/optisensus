import { JmError, type JmErrorCode } from './errors.ts'
import { JM_MEDIA_ROLES, JM_PURPOSES, type JmMediaRole, type JmPurpose } from './types.ts'

type RecordValue = Record<string, unknown>

export const JM_DEFAULT_NAME = '新的人物与音色'
export const JM_MAX_NAME_LENGTH = 80
export const JM_MAX_BYTES = 2 * 1024 * 1024 * 1024
export const JM_MAX_SCRIPT_LENGTH = 200_000
export const JM_MAX_SCENE_LENGTH = 20_000
export const JM_MAX_MODEL_PARAMETERS_BYTES = 32_768

const identityFields = [
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'workbench',
  'userId',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
]

export type JmParseFailure = {
  ok: false
  tampered: boolean
  code?: JmErrorCode
  message?: string
}

export type JmParsed<T> = { ok: true; value: T } | JmParseFailure

export function failure(tampered = false, code?: JmErrorCode, message?: string): JmParseFailure {
  return {
    ok: false,
    tampered,
    ...(code === undefined ? {} : { code }),
    ...(message === undefined ? {} : { message }),
  }
}

export function parseJm<T>(parsed: JmParsed<T>): T {
  if (parsed.ok) return parsed.value
  throw new JmError(
    parsed.code ?? 'INVALID_JM_INPUT',
    parsed.message ?? '请求参数不合法',
    parsed.tampered ? 'identity_tampering' : 'invalid_jm_input',
  )
}

export function recordOf(body: unknown): RecordValue | undefined {
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as RecordValue) : undefined
}

export type ShapeCheck = { ok: true } | { ok: false; tampered: boolean }

export function checkAllowed(record: RecordValue, allowed: readonly string[]): ShapeCheck {
  const extra = Object.keys(record).filter((key) => !allowed.includes(key))
  if (extra.length === 0) return { ok: true }
  return { ok: false, tampered: extra.some((key) => identityFields.includes(key)) }
}

export function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

export function isMediaRole(value: unknown): value is JmMediaRole {
  return typeof value === 'string' && (JM_MEDIA_ROLES as readonly string[]).includes(value)
}

export function isJmPurpose(value: unknown): value is JmPurpose {
  return typeof value === 'string' && (JM_PURPOSES as readonly string[]).includes(value)
}

export function normalizedContentType(value: string): string {
  return value.trim().toLowerCase()
}

export function validContentType(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 127 &&
    /^[A-Za-z0-9][A-Za-z0-9.+-]*\/[A-Za-z0-9][A-Za-z0-9.+-]*$/u.test(value.trim())
  )
}

export function isSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
}
