import type { AuthSession, AuthUser, PasswordResetRequestView, PasswordResetStatus } from './auth-types.mts'

export type Row = Record<string, unknown>

const RESET_STATUSES = new Set<PasswordResetStatus>(['pending', 'approved', 'rejected', 'consumed'])

export function text(row: Row, key: string): string {
  const value = row[key]
  if (typeof value !== 'string') throw new Error(`认证记录缺少字段 ${key}`)
  return value
}

function nullableText(row: Row, key: string): string | null {
  const value = row[key]
  return typeof value === 'string' ? value : null
}

function dateOf(row: Row, key: string): Date {
  const value = row[key]
  if (value instanceof Date) return value
  if (typeof value === 'string') {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  throw new Error(`认证记录缺少时间字段 ${key}`)
}

export function nullableDateOf(row: Row, key: string): Date | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value
  if (typeof value === 'string') {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  return null
}

function isoDate(row: Row, key: string): string {
  return dateOf(row, key).toISOString()
}

function nullableIsoDate(row: Row, key: string): string | null {
  return nullableDateOf(row, key)?.toISOString() ?? null
}

function recordOf(value: object): Row {
  return value as Row
}

export function betterAuthUserView(user: object): AuthUser {
  const row = recordOf(user)
  return {
    id: text(row, 'id'),
    name: text(row, 'name'),
    email: text(row, 'email'),
    mustChangePassword: row.mustChangePassword === true,
    role: typeof row.role === 'string' && row.role.trim().length > 0 ? row.role : 'user',
  }
}

export function betterAuthSessionView(session: object): AuthSession {
  const row = recordOf(session)
  return {
    id: text(row, 'id'),
    userId: text(row, 'userId'),
    createdAt: isoDate(row, 'createdAt'),
    expiresAt: isoDate(row, 'expiresAt'),
  }
}

function resetStatus(row: Row): PasswordResetStatus {
  const status = text(row, 'status')
  if (RESET_STATUSES.has(status as PasswordResetStatus)) return status as PasswordResetStatus
  throw new Error(`未知的重置请求状态 ${status}`)
}

export function resetRequestView(row: Row, email: string): PasswordResetRequestView {
  return {
    id: text(row, 'id'),
    userId: text(row, 'userId'),
    email,
    status: resetStatus(row),
    expiresAt: nullableIsoDate(row, 'expiresAt'),
    requestedAt: isoDate(row, 'requestedAt'),
    reviewedAt: nullableIsoDate(row, 'reviewedAt'),
    reviewedBy: nullableText(row, 'reviewedBy'),
    consumedAt: nullableIsoDate(row, 'consumedAt'),
  }
}

export function userFromJoin(row: Row): Row {
  const user = row.user
  if (typeof user !== 'object' || user === null || Array.isArray(user)) {
    throw new Error('认证记录缺少用户')
  }
  return user as Row
}

export function prismaErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}
