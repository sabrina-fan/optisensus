import { asRecord, type JsonRecord } from './identity-client.ts'
import type { WorkbenchDetail, WorkbenchRole } from './workbench-model.ts'

type SnapshotBase = {
  workbench: WorkbenchDetail['workbench']
  workspaceId: string
  entitlementId: string
  role: WorkbenchRole
  canWrite: boolean
  canConfigure: boolean
  canManageMembers: boolean
}

type AccessSnapshot = SnapshotBase & { projects: Map<string, boolean> }
function isRole(value: unknown): value is WorkbenchRole {
  return value === 'admin' || value === 'member' || value === 'viewer'
}

function isWorkbench(value: unknown): value is WorkbenchDetail['workbench'] {
  return value === 'ic' || value === 'cy' || value === 'jm'
}

function parseScopeBase(body: JsonRecord): SnapshotBase | undefined {
  const workspace = asRecord(body.workspace)
  if (!workspace) return undefined
  const { workbench, entitlementId, role, canWrite, canConfigure, canManageMembers } = body
  if (typeof workspace.id !== 'string') return undefined
  if (!isWorkbench(workbench)) return undefined
  if (typeof entitlementId !== 'string') return undefined
  if (!isRole(role)) return undefined
  if (typeof canWrite !== 'boolean') return undefined
  if (typeof canConfigure !== 'boolean') return undefined
  if (typeof canManageMembers !== 'boolean') return undefined
  return {
    workbench,
    workspaceId: workspace.id,
    entitlementId,
    role,
    canWrite,
    canConfigure,
    canManageMembers,
  }
}

function parseProject(value: unknown, projects: Map<string, boolean>) {
  const project = asRecord(value)
  if (!project) return false
  if (typeof project.id !== 'string' || !project.id || project.id.trim() !== project.id) return false
  if (typeof project.canWrite !== 'boolean') return false
  if (projects.has(project.id)) return false
  projects.set(project.id, project.canWrite)
  return true
}

function parseProjects(value: unknown) {
  if (!Array.isArray(value)) return undefined
  const projects = new Map<string, boolean>()
  for (const row of value) if (!parseProject(row, projects)) return undefined
  return projects
}

function parseSnapshot(payload: unknown): AccessSnapshot | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const base = parseScopeBase(body)
  if (!base) return undefined
  const projects = parseProjects(body.projects)
  if (!projects) return undefined
  return { ...base, projects }
}

function matchesSnapshot(current: AccessSnapshot, detail: WorkbenchDetail) {
  if (
    current.workbench !== detail.workbench ||
    current.workspaceId !== detail.workspace.id ||
    current.entitlementId !== detail.entitlementId ||
    current.role !== detail.role ||
    current.canWrite !== detail.canWrite ||
    current.canConfigure !== detail.canConfigure ||
    current.canManageMembers !== detail.canManageMembers
  )
    return false
  // 新建已落库但回执可能丢失。只核对页面已持有的项目，不把新增项并入原授权。
  return detail.projects.every((project) => current.projects.get(project.id) === project.canWrite)
}

export function snapshotLoss(payload: unknown, detail: WorkbenchDetail) {
  const snapshot = parseSnapshot(payload)
  if (!snapshot || !parseProjects(detail.projects)) return 'unavailable'
  return matchesSnapshot(snapshot, detail) ? null : 'permissions'
}
