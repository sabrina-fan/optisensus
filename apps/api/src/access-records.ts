import { isWorkbenchKind, isWorkspaceRole, type WorkbenchKind, type WorkspaceRole } from './access-policy.ts'

type Row = Record<string, unknown>

export type WorkspaceSummary = { id: string; name: string; role: WorkspaceRole }
export type ScopedRole = Exclude<WorkspaceRole, 'owner'>
export type Grants = Readonly<Record<string, ScopedRole>>
export type WorkspaceRecord = { scopedRoles?: boolean; id: string; name: string }
export type MembershipRecord = {
  grants?: Grants
  id: string
  workspaceId: string
  userId: string
  role: WorkspaceRole
}
export type EntitlementRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: WorkbenchKind
}
export type InvitationRecord = {
  id: string
  workspaceId: string
  email: string
  role: WorkspaceRole
  status: string
  invitedByUserId: string
}

export type AcceptInvitationResult =
  | { kind: 'accepted'; membership: MembershipRecord }
  | { kind: 'already_member' }
  | { kind: 'unavailable' }
  | { kind: 'workspace_missing' }

export function str(row: Row, key: string): string {
  const value = row[key]
  if (typeof value !== 'string') throw new Error(`业务记录缺少字段 ${key}`)
  return value
}

function roleOf(value: unknown): WorkspaceRole {
  if (!isWorkspaceRole(value)) throw new Error('业务记录角色无效')
  return value
}

function workbenchOf(value: unknown): WorkbenchKind {
  if (!isWorkbenchKind(value)) throw new Error('业务记录工作台无效')
  return value
}

export function workspaceView(row: Row): WorkspaceRecord {
  return {
    id: str(row, 'id'),
    name: str(row, 'name'),
    ...(row.scopedRoles === true ? { scopedRoles: true } : {}),
  }
}

function grantsOf(value: unknown): Grants {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('无效工作台授权')
  const entries = Object.entries(value).map(([key, v]) => {
    const role = roleOf(v)
    if (role === 'owner') throw new Error('无效工作台角色')
    return [key, role] as const
  })
  return Object.fromEntries(entries)
}

export function forOpening(
  member: MembershipRecord | null,
  opening: { id: string } | null,
): MembershipRecord | null {
  if (!member || !opening) return null
  if (!member.grants) return member
  if (!Object.hasOwn(member.grants, opening.id)) return null
  const role = member.grants[opening.id]
  return role ? { ...member, role } : null
}

export function membershipView(row: Row): MembershipRecord {
  return {
    id: str(row, 'id'),
    workspaceId: str(row, 'workspaceId'),
    userId: str(row, 'userId'),
    ...(row.workbenchRoles == null ? {} : { grants: grantsOf(row.workbenchRoles) }),
    role: roleOf(row.role),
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

export function invitationView(row: Row): InvitationRecord {
  return {
    id: str(row, 'id'),
    workspaceId: str(row, 'workspaceId'),
    email: str(row, 'email'),
    role: roleOf(row.role),
    status: str(row, 'status'),
    invitedByUserId: str(row, 'invitedByUserId'),
  }
}
