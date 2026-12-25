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
  workbench: WorkbenchKind
  label: string
  canWrite: boolean
  projects: ProjectSummary[]
}

export type WorkspaceEntry = {
  id: string
  name: string
  role: WorkspaceRole
  workbenches: WorkbenchEntry[]
}

export type WorkbenchDetail = {
  workspace: { id: string; name: string }
  role: WorkspaceRole
  workbench: WorkbenchKind
  label: string
  canWrite: boolean
  projects: ProjectSummary[]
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

export function isManagerRole(role: WorkspaceRole): boolean {
  return role === 'owner' || role === 'admin'
}
