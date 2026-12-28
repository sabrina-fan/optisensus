export type WorkbenchKind = 'ic' | 'cy' | 'jm'
const WORKBENCH_KINDS: readonly WorkbenchKind[] = ['ic', 'cy', 'jm']
export const WORKBENCH_LABELS: Readonly<Record<WorkbenchKind, string>> = {
  ic: 'IC 工作台',
  cy: 'CY 工作台',
  jm: 'JM 工作台',
}

export type WorkbenchRole = 'admin' | 'member' | 'viewer'
const WORKBENCH_ROLES: readonly WorkbenchRole[] = ['admin', 'member', 'viewer']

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

export function isWorkbenchRole(value: unknown): value is WorkbenchRole {
  return typeof value === 'string' && (WORKBENCH_ROLES as readonly string[]).includes(value)
}

export function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && identifierPattern.test(value)
}

export function canWriteRole(role: WorkbenchRole): boolean {
  return role !== 'viewer'
}

export function canManageWorkbench(role: WorkbenchRole): boolean {
  return role === 'admin'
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
