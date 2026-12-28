export type WorkbenchKind = 'ic' | 'cy' | 'jm'
export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer'

export type ProjectSummary = {
  id: string
  name: string
  version: number
  updatedAt: string
  canWrite: boolean
}

export type WorkbenchEntry = {
  role?: WorkspaceRole
  entitlementId?: string
  canConfigure?: boolean
  canManageMembers?: boolean
  workbench: WorkbenchKind
  label: string
  canWrite: boolean
  projects: ProjectSummary[]
}

export type WorkspaceEntry = {
  id: string
  name: string
  role: WorkspaceRole | null
  workbenches: WorkbenchEntry[]
}

export type WorkbenchDetail = WorkbenchEntry & {
  workspace: { id: string; name: string }
  role: WorkspaceRole
}

export const ROLE_LABELS: Readonly<Record<WorkspaceRole, string>> = {
  owner: '所有者',
  admin: '管理员',
  member: '成员',
  viewer: '查看者',
}

export function permissionLabel(canWrite: boolean): string {
  return canWrite ? '可读写' : '只读'
}

export function isManagerRole(role: WorkspaceRole | null): boolean {
  return role === 'owner' || role === 'admin'
}

export function roleLabel(entry: WorkbenchEntry) {
  if (!entry.role) return ''
  if (!entry.entitlementId) return ROLE_LABELS[entry.role]
  return { admin: '工作台管理员', member: '普通用户', viewer: '只读用户', owner: '所有者' }[entry.role]
}
export function canConfigure(detail: WorkbenchDetail) {
  return detail.canConfigure ?? isManagerRole(detail.role)
}
