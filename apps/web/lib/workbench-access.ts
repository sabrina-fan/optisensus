import { asRecord } from './identity-client.ts'
import type {
  ProjectSummary,
  WorkbenchDetail,
  WorkbenchEntry,
  WorkbenchKind,
  WorkspaceEntry,
  WorkbenchRole,
} from './workbench-model.ts'

export type WorkbenchListResult =
  | { kind: 'data'; data: WorkspaceEntry[] }
  | { kind: 'redirect'; to: string }
  | { kind: 'denied' }
  | { kind: 'unavailable'; message: string }

export type WorkbenchDetailResult =
  | { kind: 'data'; data: WorkbenchDetail }
  | { kind: 'redirect'; to: string }
  | { kind: 'denied' }
  | { kind: 'unavailable'; message: string }

type FetchOutcome = {
  status: number
  payload: unknown
  failed: boolean
}

type Redirect = { kind: 'redirect'; to: string }

const unavailableMessage = '业务服务暂不可用，请稍后重试'
const genericUnavailable = '工作台暂时无法进入，请稍后重试'

function isWorkbenchKind(value: unknown): value is WorkbenchKind {
  return value === 'ic' || value === 'cy' || value === 'jm'
}

function isWorkbenchRoleValue(value: unknown): value is WorkbenchRole {
  return value === 'admin' || value === 'member' || value === 'viewer'
}

function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/u.test(value)
}

async function requestApi(baseUrl: string, path: string, cookie: string): Promise<FetchOutcome> {
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'GET',
      headers: { Accept: 'application/json', Cookie: cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    const payload = await response.json().catch(() => undefined)
    return { status: response.status, payload, failed: false }
  } catch {
    return { status: 0, payload: undefined, failed: true }
  }
}

function redirectFor(outcome: FetchOutcome): Redirect | undefined {
  if (outcome.status === 401) return { kind: 'redirect', to: '/login' }
  if (outcome.status === 403 && asRecord(outcome.payload)?.code === 'PASSWORD_CHANGE_REQUIRED') {
    return { kind: 'redirect', to: '/change-password' }
  }
  return undefined
}

function parseProject(value: unknown): ProjectSummary | undefined {
  const project = asRecord(value)
  if (!project) return undefined
  if (typeof project.id !== 'string' || typeof project.name !== 'string') return undefined
  if (typeof project.updatedAt !== 'string' || typeof project.canWrite !== 'boolean') return undefined
  if (!Number.isSafeInteger(project.version) || (project.version as number) < 1) return undefined
  return {
    id: project.id,
    name: project.name,
    version: project.version as number,
    updatedAt: project.updatedAt,
    canWrite: project.canWrite,
  }
}

function parseProjects(value: unknown): ProjectSummary[] | undefined {
  if (!Array.isArray(value)) return undefined
  const projects: ProjectSummary[] = []
  for (const item of value) {
    const project = parseProject(item)
    if (!project) return undefined
    projects.push(project)
  }
  return projects
}

function scopedAccess(row: Record<string, unknown>) {
  const { role, entitlementId, canConfigure, canManageMembers } = row
  if (!isWorkbenchRoleValue(role) || !isIdentifier(entitlementId)) return undefined
  if (typeof canConfigure !== 'boolean' || typeof canManageMembers !== 'boolean') return undefined
  return { role, entitlementId, canConfigure, canManageMembers }
}

function parseWorkbenchEntry(value: unknown): WorkbenchEntry | undefined {
  const entry = asRecord(value)
  if (!entry || !isWorkbenchKind(entry.workbench) || typeof entry.label !== 'string') return undefined
  if (typeof entry.canWrite !== 'boolean') return undefined
  const scope = scopedAccess(entry)
  if (!scope) return undefined
  const projects = parseProjects(entry.projects)
  if (!projects) return undefined
  return {
    ...scope,
    workbench: entry.workbench,
    label: entry.label,
    canWrite: entry.canWrite,
    projects,
  }
}

function parseWorkspace(value: unknown): WorkspaceEntry | undefined {
  const workspace = asRecord(value)
  if (!workspace || !isIdentifier(workspace.id) || typeof workspace.name !== 'string') return undefined
  if (!Array.isArray(workspace.workbenches)) return undefined
  const workbenches: WorkbenchEntry[] = []
  for (const item of workspace.workbenches) {
    const entry = parseWorkbenchEntry(item)
    if (!entry) return undefined
    workbenches.push(entry)
  }
  return { id: workspace.id, name: workspace.name, workbenches }
}

function parseWorkspaceList(payload: unknown): WorkspaceEntry[] | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok' || !Array.isArray(body.workspaces)) return undefined
  const workspaces: WorkspaceEntry[] = []
  for (const item of body.workspaces) {
    const workspace = parseWorkspace(item)
    if (!workspace) return undefined
    workspaces.push(workspace)
  }
  return workspaces
}

function parseDetailWorkspace(value: unknown): { id: string; name: string } | undefined {
  const workspace = asRecord(value)
  if (!workspace || !isIdentifier(workspace.id) || typeof workspace.name !== 'string') return undefined
  return { id: workspace.id, name: workspace.name }
}

function parseWorkbenchDetail(payload: unknown): WorkbenchDetail | undefined {
  const body = asRecord(payload)
  if (body?.status !== 'ok' || !isWorkbenchRoleValue(body.role)) return undefined
  const workspace = parseDetailWorkspace(body.workspace)
  const entry = parseWorkbenchEntry(body)
  if (!entry || !workspace) return undefined
  return { ...entry, role: body.role, workspace }
}

export async function loadWorkspaceList(baseUrl: string, cookie: string): Promise<WorkbenchListResult> {
  const outcome = await requestApi(baseUrl, '/v1/workbench/workbenches', cookie)
  const redirect = redirectFor(outcome)
  if (redirect) return redirect
  if (outcome.failed) return { kind: 'unavailable', message: unavailableMessage }
  if (outcome.status === 403) return { kind: 'denied' }
  const workspaces = outcome.status === 200 ? parseWorkspaceList(outcome.payload) : undefined
  return workspaces
    ? { kind: 'data', data: workspaces }
    : { kind: 'unavailable', message: genericUnavailable }
}

function resolveWorkspaceId(
  workspaces: WorkspaceEntry[],
  workbench: WorkbenchKind,
  provided: string | undefined,
): string | undefined {
  if (provided !== undefined) return isIdentifier(provided) ? provided : undefined
  return workspaces.find((workspace) => workspace.workbenches.some((entry) => entry.workbench === workbench))
    ?.id
}

export async function loadWorkbenchAccess(
  baseUrl: string,
  cookie: string,
  workbenchValue: string,
  workspaceIdValue: string | undefined,
): Promise<WorkbenchDetailResult> {
  const result = await loadWorkbenchContext(baseUrl, cookie, workbenchValue, workspaceIdValue)
  return result.kind === 'data' ? { kind: 'data', data: result.data } : result
}

type WorkbenchContextResult =
  | Exclude<WorkbenchDetailResult, { kind: 'data' }>
  | { kind: 'data'; data: WorkbenchDetail; workspaces: WorkspaceEntry[]; selected: WorkspaceEntry }

export async function loadWorkbenchContext(
  baseUrl: string,
  cookie: string,
  workbenchValue: string,
  workspaceIdValue: string | undefined,
): Promise<WorkbenchContextResult> {
  if (!isWorkbenchKind(workbenchValue)) return { kind: 'denied' }
  const listed = await loadWorkspaceList(baseUrl, cookie)
  if (listed.kind !== 'data') return listed
  const workspaceId = resolveWorkspaceId(listed.data, workbenchValue, workspaceIdValue)
  const selected = listed.data.find((item) => item.id === workspaceId)
  if (!selected) return { kind: 'denied' }
  const path = `/v1/workbench/workspaces/${encodeURIComponent(selected.id)}/workbenches/${workbenchValue}/projects`
  const outcome = await requestApi(baseUrl, path, cookie)
  const redirect = redirectFor(outcome)
  if (redirect) return redirect
  if (outcome.failed) return { kind: 'unavailable', message: unavailableMessage }
  if (outcome.status === 403 || outcome.status === 400) return { kind: 'denied' }
  const detail = outcome.status === 200 ? parseWorkbenchDetail(outcome.payload) : undefined
  return detail
    ? { kind: 'data', data: detail, workspaces: listed.data, selected }
    : { kind: 'unavailable', message: genericUnavailable }
}
