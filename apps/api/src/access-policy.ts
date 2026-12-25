export type WorkbenchKind = 'ic' | 'cy' | 'jm'
const WORKBENCH_KINDS: readonly WorkbenchKind[] = ['ic', 'cy', 'jm']
export const WORKBENCH_LABELS: Readonly<Record<WorkbenchKind, string>> = {
  ic: 'IC 工作台',
  cy: 'CY 工作台',
  jm: 'JM 工作台',
}

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer'
const WORKSPACE_ROLES: readonly WorkspaceRole[] = ['owner', 'admin', 'member', 'viewer']

export type AccessResult = {
  status: number
  body: unknown
  contentType?: string
  headers?: Record<string, string | string[]>
}

export class AccessError extends Error {
  override readonly name = 'AccessError'
  readonly code: string
  readonly status: number
  readonly reason: string

  constructor(code: string, message: string, status: number, reason: string) {
    super(message)
    this.code = code
    this.status = status
    this.reason = reason
  }
}

export function accessFail(code: string, message: string, status: number, reason: string): never {
  throw new AccessError(code, message, status, reason)
}

const identifierPattern = /^[A-Za-z0-9._:-]{1,128}$/u
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u
const identityFields = [
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'projectId',
  'workbench',
  'userId',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
]

export function isWorkbenchKind(value: unknown): value is WorkbenchKind {
  return typeof value === 'string' && (WORKBENCH_KINDS as readonly string[]).includes(value)
}

export function isWorkspaceRole(value: unknown): value is WorkspaceRole {
  return typeof value === 'string' && (WORKSPACE_ROLES as readonly string[]).includes(value)
}

export function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && identifierPattern.test(value)
}

export function canWriteRole(role: WorkspaceRole): boolean {
  return role !== 'viewer'
}

export function canManageWorkspace(role: WorkspaceRole): boolean {
  return role === 'owner' || role === 'admin'
}

export function canAssignRole(actorRole: WorkspaceRole, newRole: WorkspaceRole): boolean {
  if (actorRole === 'owner') return true
  return actorRole === 'admin' && (newRole === 'member' || newRole === 'viewer')
}

export function canManageTargetRole(actorRole: WorkspaceRole, targetRole: WorkspaceRole): boolean {
  if (actorRole === 'owner') return true
  return actorRole === 'admin' && (targetRole === 'member' || targetRole === 'viewer')
}

type RecordValue = Record<string, unknown>

type LenientParse = { ok: true; record: RecordValue } | { ok: false; tampered: boolean }

function exactRecord(body: unknown, keys: readonly string[]): LenientParse {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, tampered: false }
  }
  const record = body as RecordValue
  const names = Object.keys(record)
  const extra = names.filter((name) => !keys.includes(name))
  if (extra.length > 0) {
    return { ok: false, tampered: extra.some((name) => identityFields.includes(name)) }
  }
  if (!keys.every((key) => names.includes(key))) return { ok: false, tampered: false }
  return { ok: true, record }
}

function validName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 && value.trim().length > 0
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase()
}

function validEmail(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length <= 254 && emailPattern.test(normalizeEmail(value))
}

export function projectView(row: Record<string, unknown>): {
  id: string
  name: string
  version: number
  updatedAt: string
} {
  const updated = row.updatedAt
  const updatedAt =
    updated instanceof Date ? updated.toISOString() : typeof updated === 'string' ? updated : ''
  const version = typeof row.version === 'number' ? row.version : Number(row.version)
  if (!Number.isInteger(version) || version < 1) throw new Error('业务记录缺少项目版本')
  return { id: String(row.id), name: String(row.name), version, updatedAt }
}

export type ParsedValue<T> = { ok: true; value: T } | { ok: false; tampered: boolean }

export function parseWorkspaceCreateBody(body: unknown): ParsedValue<{ name: string; email: string }> {
  const parsed = exactRecord(body, ['name', 'ownerEmail'])
  if (!parsed.ok) return parsed
  if (!validName(parsed.record.name) || !validEmail(parsed.record.ownerEmail)) {
    return { ok: false, tampered: false }
  }
  return {
    ok: true,
    value: { name: parsed.record.name, email: normalizeEmail(parsed.record.ownerEmail) },
  }
}

export function parseInvitationBody(body: unknown): ParsedValue<{ email: string; role: WorkspaceRole }> {
  const parsed = exactRecord(body, ['email', 'role'])
  if (!parsed.ok) return parsed
  if (!validEmail(parsed.record.email) || !isWorkspaceRole(parsed.record.role)) {
    return { ok: false, tampered: false }
  }
  return {
    ok: true,
    value: { email: normalizeEmail(parsed.record.email), role: parsed.record.role },
  }
}

export function parseRoleBody(body: unknown): ParsedValue<WorkspaceRole> {
  const parsed = exactRecord(body, ['role'])
  if (!parsed.ok) return parsed
  if (!isWorkspaceRole(parsed.record.role)) return { ok: false, tampered: false }
  return { ok: true, value: parsed.record.role }
}

export function parseWorkbenchBody(body: unknown): ParsedValue<WorkbenchKind> {
  const parsed = exactRecord(body, ['workbench'])
  if (!parsed.ok) return parsed
  if (!isWorkbenchKind(parsed.record.workbench)) return { ok: false, tampered: false }
  return { ok: true, value: parsed.record.workbench }
}

export function parseProjectNameBody(body: unknown): ParsedValue<string> {
  const parsed = exactRecord(body, ['name'])
  if (!parsed.ok) return parsed
  if (!validName(parsed.record.name)) return { ok: false, tampered: false }
  return { ok: true, value: parsed.record.name }
}

export function parseWorkspaceSettingsBody(body: unknown): ParsedValue<string> {
  const parsed = exactRecord(body, ['name'])
  if (!parsed.ok) return parsed
  if (!validName(parsed.record.name)) return { ok: false, tampered: false }
  return { ok: true, value: parsed.record.name }
}
