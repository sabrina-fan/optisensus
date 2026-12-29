import { asRecord } from './identity-client.ts'
import type { WorkbenchEntry, WorkbenchKind, WorkbenchRole, WorkspaceEntry } from './workbench-model.ts'

export function manageableEntries(workspace: Pick<WorkspaceEntry, 'workbenches'>): WorkbenchEntry[] {
  return workspace.workbenches.filter((entry) => entry.canManageMembers)
}

type AdminWorkspaceView = { id: string; name: string }

export type AdminUserRow = {
  userId: string
  name: string
  email: string
  role: WorkbenchRole
  mustChangePassword: boolean
}

export type AdminUsersPayload = {
  workspace: AdminWorkspaceView
  role: WorkbenchRole
  users: AdminUserRow[]
}

export type AdminWorkbenchOption = { workbench: string; label: string }

export type AdminSettingsPayload = {
  workspace: AdminWorkspaceView
  role: WorkbenchRole
  workbenches: AdminWorkbenchOption[]
}

export type AdminExtensionView = {
  kind: string
  name: string
  version: string
  featureId: string
  title: string
  resourceClass: string
  workbenches: string[]
}

export type AdminLogRow = {
  traceId: string
  category: string
  action: string
  outcome: string
  actorId: string | null
  resourceType: string | null
  resourceId: string | null
  errorCode: string | null
  durationMs: number
  createdAt: string
}

export type AdminConsoleTarget = {
  workspaceId: string
  workspaceName: string
  role: WorkbenchRole
  workbench?: WorkbenchKind
  workbenchLabel?: string
}

const ROLES: readonly WorkbenchRole[] = ['admin', 'member', 'viewer']

function roleOf(value: unknown): WorkbenchRole | undefined {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
    ? (value as WorkbenchRole)
    : undefined
}

function stringOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function nullableString(value: unknown): string | null | undefined {
  if (value === null) return null
  return typeof value === 'string' ? value : undefined
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') return undefined
    result.push(item)
  }
  return result
}

function parseArray<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items: T[] = []
  for (const item of value) {
    const parsed = parse(item)
    if (parsed === undefined) return undefined
    items.push(parsed)
  }
  return items
}

function parseWorkspace(value: unknown): AdminWorkspaceView | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const id = stringOf(record.id)
  const name = typeof record.name === 'string' ? record.name : undefined
  return id && name !== undefined ? { id, name } : undefined
}

function parseUser(value: unknown): AdminUserRow | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const role = roleOf(record.role)
  const userId = stringOf(record.userId)
  const name = stringOf(record.name)
  const email = stringOf(record.email)
  if (!role || !userId || !name || !email) return undefined
  if (typeof record.mustChangePassword !== 'boolean') return undefined
  return { userId, name, email, role, mustChangePassword: record.mustChangePassword }
}

export function parseAdminUsersPayload(payload: unknown): AdminUsersPayload | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const workspace = parseWorkspace(body.workspace)
  const role = roleOf(body.role)
  const users = parseArray(body.users, parseUser)
  if (!workspace || !role || !users) return undefined
  return { workspace, role, users }
}

function parseWorkbenchOption(value: unknown): AdminWorkbenchOption | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const workbench = stringOf(record.workbench)
  const label = stringOf(record.label)
  return workbench && label ? { workbench, label } : undefined
}

export function parseAdminSettingsPayload(payload: unknown): AdminSettingsPayload | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const workspace = parseWorkspace(body.workspace)
  const role = roleOf(body.role)
  const workbenches = parseArray(body.workbenches, parseWorkbenchOption)
  if (!workspace || !role || !workbenches) return undefined
  return { workspace, role, workbenches }
}

function parseExtension(value: unknown): AdminExtensionView | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const workbenches = stringList(record.workbenches)
  const kind = stringOf(record.kind)
  const name = stringOf(record.name)
  const version = stringOf(record.version)
  const featureId = stringOf(record.featureId)
  const title = stringOf(record.title)
  const resourceClass = stringOf(record.resourceClass)
  if (!workbenches) return undefined
  if (!kind || !name || !version || !featureId || !title || !resourceClass) return undefined
  return { kind, name, version, featureId, title, resourceClass, workbenches }
}

export function parseAdminExtensionsPayload(payload: unknown): AdminExtensionView[] | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  return parseArray(body.extensions, parseExtension)
}

function logTexts(record: Record<string, unknown>):
  | {
      traceId: string
      category: string
      action: string
      outcome: string
      createdAt: string
    }
  | undefined {
  const traceId = stringOf(record.traceId)
  const category = stringOf(record.category)
  const action = stringOf(record.action)
  const outcome = stringOf(record.outcome)
  const createdAt = stringOf(record.createdAt)
  if (!traceId) return undefined
  if (!category || !action || !outcome || !createdAt) return undefined
  return { traceId, category, action, outcome, createdAt }
}

function logOptionals(record: Record<string, unknown>):
  | {
      actorId: string | null
      resourceType: string | null
      resourceId: string | null
      errorCode: string | null
    }
  | undefined {
  const actorId = nullableString(record.actorId)
  const resourceType = nullableString(record.resourceType)
  const resourceId = nullableString(record.resourceId)
  const errorCode = nullableString(record.errorCode)
  if (actorId === undefined) return undefined
  if (resourceType === undefined || resourceId === undefined || errorCode === undefined) return undefined
  return { actorId, resourceType, resourceId, errorCode }
}

function parseLogRow(value: unknown): AdminLogRow | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const texts = logTexts(record)
  const optionals = logOptionals(record)
  const durationMs = record.durationMs
  if (!texts || !optionals) return undefined
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) return undefined
  return {
    traceId: texts.traceId,
    category: texts.category,
    action: texts.action,
    outcome: texts.outcome,
    actorId: optionals.actorId,
    resourceType: optionals.resourceType,
    resourceId: optionals.resourceId,
    errorCode: optionals.errorCode,
    durationMs,
    createdAt: texts.createdAt,
  }
}

export function parseAdminLogsPayload(payload: unknown): AdminLogRow[] | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  return parseArray(body.records, parseLogRow)
}

export function extensionLabel(extension: AdminExtensionView): string {
  return `${extension.kind}:${extension.name}@${extension.version}`
}
