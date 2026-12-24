import { isWorkbenchKind, isWorkspaceRole, type WorkbenchKind, type WorkspaceRole } from './access-policy.js'

type Row = Record<string, unknown>

export type WorkspaceSummary = { id: string; name: string; role: WorkspaceRole }
export type WorkspaceRecord = { id: string; name: string }
export type MembershipRecord = {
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
  return { id: str(row, 'id'), name: str(row, 'name') }
}

export function membershipView(row: Row): MembershipRecord {
  return {
    id: str(row, 'id'),
    workspaceId: str(row, 'workspaceId'),
    userId: str(row, 'userId'),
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
