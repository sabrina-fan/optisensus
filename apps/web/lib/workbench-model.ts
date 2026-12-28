export type WorkbenchKind = 'ic' | 'cy' | 'jm'
export type WorkbenchRole = 'admin' | 'member' | 'viewer'

export type ProjectSummary = {
  id: string
  name: string
  version: number
  updatedAt: string
  canWrite: boolean
}

export type WorkbenchEntry = {
  role?: WorkbenchRole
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
  workbenches: WorkbenchEntry[]
}

export type WorkbenchDetail = WorkbenchEntry & {
  workspace: { id: string; name: string }
  role: WorkbenchRole
}

export const ROLE_LABELS: Readonly<Record<WorkbenchRole, string>> = {
  admin: '工作台管理员',
  member: '普通用户',
  viewer: '只读用户',
}

export function permissionLabel(canWrite: boolean): string {
  return canWrite ? '可读写' : '只读'
}

export function isManagerRole(role: WorkbenchRole | null | undefined): boolean {
  return role === 'admin'
}

export function roleLabel(entry: Pick<WorkbenchEntry, 'role'>) {
  return entry.role ? ROLE_LABELS[entry.role] : ''
}

export function canConfigure(detail: WorkbenchDetail) {
  return detail.canConfigure ?? isManagerRole(detail.role)
}
