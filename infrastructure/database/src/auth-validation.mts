import { fail } from './auth-errors.mts'

const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_LENGTH = 128
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/u

export function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') fail('INVALID_INPUT', '邮箱格式不正确')
  const email = raw.trim().toLowerCase()
  if (email.length < 3 || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    fail('INVALID_INPUT', '邮箱格式不正确')
  }
  return email
}

export function normalizeName(raw: unknown, email: string): string {
  if (raw === undefined) return email.split('@')[0] ?? '用户'
  if (typeof raw !== 'string') fail('INVALID_INPUT', '姓名格式不正确')
  const name = raw.trim()
  if (name.length < 1 || name.length > 120) fail('INVALID_INPUT', '姓名长度须为 1-120 个字符')
  return name
}

export function assertPassword(raw: unknown, field = '密码'): string {
  if (typeof raw !== 'string') fail('INVALID_INPUT', `${field}格式不正确`)
  if (raw.length < MIN_PASSWORD_LENGTH || raw.length > MAX_PASSWORD_LENGTH) {
    fail('INVALID_INPUT', `${field}长度须为 ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} 个字符`)
  }
  return raw
}

export function seconds(value: number | undefined, fallback: number, name: string, maximum: number): number {
  if (value === undefined) return fallback
  if (!Number.isInteger(value) || value < 1 || value > maximum) {
    throw new Error(`${name} 须为 1-${maximum} 的整数`)
  }
  return value
}
