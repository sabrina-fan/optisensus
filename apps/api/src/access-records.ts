import { isWorkbenchKind, isWorkbenchRole, type WorkbenchKind, type WorkbenchRole } from './access-policy.ts'

type Row = Record<string, unknown>

export type WorkspaceSummary = { id: string; name: string }
export type Grants = Readonly<Record<string, WorkbenchRole>>
export type WorkspaceRecord = { id: string; name: string }
export type MembershipRecord = {
  grants: Grants
  id: string
  workspaceId: string
  userId: string
}
export type ScopedMembership = MembershipRecord & { role: WorkbenchRole }
export type EntitlementRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: WorkbenchKind
}

export function str(row: Row, key: string): string {
  const value = row[key]
  if (typeof value !== 'string') throw new Error(`业务记录缺少字段 ${key}`)
  return value
}

function roleOf(value: unknown): WorkbenchRole {
  if (!isWorkbenchRole(value)) throw new Error('业务记录角色无效')
  return value
}

function workbenchOf(value: unknown): WorkbenchKind {
  if (!isWorkbenchKind(value)) throw new Error('业务记录工作台无效')
  return value
}

export function workspaceView(row: Row): WorkspaceRecord {
  return { id: str(row, 'id'), name: str(row, 'name') }
}

export function grantsOf(value: unknown): Grants {
  if (value == null) return {}
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('无效工作台授权')
  const entries = Object.entries(value).map(([key, v]) => [key, roleOf(v)] as const)
  return Object.fromEntries(entries)
}

export function forOpening(
  member: MembershipRecord | null,
  opening: { id: string } | null,
): ScopedMembership | null {
  if (!member || !opening) return null
  if (!Object.hasOwn(member.grants, opening.id)) return null
  const role = member.grants[opening.id]
  return role ? { ...member, role } : null
}

export function membershipView(row: Row): MembershipRecord {
  return {
    id: str(row, 'id'),
    workspaceId: str(row, 'workspaceId'),
    userId: str(row, 'userId'),
    grants: grantsOf(row.workbenchRoles),
  }
}

export function entitlementView(row: Row): EntitlementRecord {
  return {
    id: str(row, 'id'),
    workspaceId: str(row, 'workspaceId'),
    ownerNamespace: str(row, 'ownerNamespace'),
    workbench: workbenchOf(row.workbench),
  }
}
