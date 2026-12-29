import { asRecord, readJsonRecord, type JsonRecord } from '../../../lib/identity-client.ts'
import type {
  ProjectSummary,
  WorkbenchEntry,
  WorkbenchKind,
  WorkbenchRole,
  WorkspaceEntry,
} from '../../../lib/workbench-model.ts'
import {
  classifyIntegrationResponse,
  classifyTransportFailure,
  integrationFailure,
  isTimeoutError,
  type IntegrationFailure,
  type IntegrationResult,
} from './integration-failure.ts'

const SERVER_TIMEOUT_MS = 5000
const IDENTIFIER = /^[A-Za-z0-9._:-]{1,128}$/u

type IntegrationPageUser = { id: string; name: string; email: string }

type IntegrationIdentityLoad =
  | { kind: 'data'; user: IntegrationPageUser }
  | { kind: 'redirect'; to: '/login' | '/change-password' }
  | { kind: 'error'; error: IntegrationFailure }

type IntegrationWorkspaceLoad =
  | { kind: 'data'; workspaces: WorkspaceEntry[] }
  | { kind: 'redirect'; to: '/login' | '/change-password' }
  | { kind: 'error'; error: IntegrationFailure }

async function requestServer(
  baseUrl: string,
  path: string,
  cookie: string,
): Promise<IntegrationResult<JsonRecord>> {
  const timeout = AbortSignal.timeout(SERVER_TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: 'GET',
      headers: { Accept: 'application/json', Cookie: cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: timeout,
    })
  } catch (error) {
    return classifyTransportFailure({ cancelled: false, timedOut: timeout.aborted || isTimeoutError(error) })
  }
  const payload = await readJsonRecord(response)
  if (timeout.aborted) return classifyTransportFailure({ cancelled: false, timedOut: true })
  const result = classifyIntegrationResponse(response.status, payload)
  if (result.kind === 'data' && response.status !== 200) {
    return { kind: 'error', error: integrationFailure('invalid-response', '业务响应异常，请稍后重试') }
  }
  return result
}

function parseUser(value: unknown): IntegrationPageUser | undefined {
  const user = asRecord(value)
  if (!user || typeof user.id !== 'string' || typeof user.name !== 'string') return undefined
  if (typeof user.email !== 'string') return undefined
  return { id: user.id, name: user.name, email: user.email }
}

export async function loadIntegrationIdentity(
  baseUrl: string,
  cookie: string,
): Promise<IntegrationIdentityLoad> {
  const result = await requestServer(baseUrl, '/v1/workbench', cookie)
  if (result.kind === 'redirect') return result
  if (result.kind === 'error') return result
  if (result.kind === 'cancelled') {
    return { kind: 'error', error: integrationFailure('timeout', '请求超时，请稍后重试。') }
  }
  const user = result.data.status === 'ok' ? parseUser(result.data.user) : undefined
  return user
    ? { kind: 'data', user }
    : {
        kind: 'error',
        error: integrationFailure('invalid-response', '用户身份响应无法解析，请稍后重试。'),
      }
}

function isWorkbenchKind(value: unknown): value is WorkbenchKind {
  return value === 'ic' || value === 'cy' || value === 'jm'
}

function isWorkbenchRole(value: unknown): value is WorkbenchRole {
  return value === 'admin' || value === 'member' || value === 'viewer'
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function validIdentifier(value: unknown): value is string {
  return typeof value === 'string' && IDENTIFIER.test(value)
}

function parseProject(value: unknown): ProjectSummary | undefined {
  const row = asRecord(value)
  if (!row || !text(row.id) || typeof row.name !== 'string' || typeof row.updatedAt !== 'string') {
    return undefined
  }
  if (
    typeof row.canWrite !== 'boolean' ||
    !Number.isSafeInteger(row.version) ||
    (row.version as number) < 1
  ) {
    return undefined
  }
  return {
    id: row.id,
    name: row.name,
    version: row.version as number,
    updatedAt: row.updatedAt,
    canWrite: row.canWrite,
  }
}

function parseWorkbenchHeader(row: JsonRecord) {
  if (!isWorkbenchKind(row.workbench) || typeof row.label !== 'string') return undefined
  if (!isWorkbenchRole(row.role) || !validIdentifier(row.entitlementId)) return undefined
  return {
    workbench: row.workbench,
    label: row.label,
    role: row.role,
    entitlementId: row.entitlementId,
  }
}

function parseWorkbenchFlags(row: JsonRecord) {
  if (typeof row.canWrite !== 'boolean' || typeof row.canConfigure !== 'boolean') return undefined
  if (typeof row.canManageMembers !== 'boolean') return undefined
  return {
    canWrite: row.canWrite,
    canConfigure: row.canConfigure,
    canManageMembers: row.canManageMembers,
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

function parseWorkbench(value: unknown): WorkbenchEntry | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const header = parseWorkbenchHeader(row)
  const flags = parseWorkbenchFlags(row)
  const projects = parseProjects(row.projects)
  if (!header || !flags || !projects) return undefined
  return { ...header, ...flags, projects }
}

function parseWorkbenches(value: unknown): WorkbenchEntry[] | undefined {
  if (!Array.isArray(value)) return undefined
  const workbenches: WorkbenchEntry[] = []
  for (const item of value) {
    const workbench = parseWorkbench(item)
    if (!workbench) return undefined
    workbenches.push(workbench)
  }
  return workbenches
}

function parseWorkspace(value: unknown): WorkspaceEntry | undefined {
  const row = asRecord(value)
  if (!row || !validIdentifier(row.id) || typeof row.name !== 'string') return undefined
  const workbenches = parseWorkbenches(row.workbenches)
  return workbenches ? { id: row.id, name: row.name, workbenches } : undefined
}

function parseWorkspaces(payload: JsonRecord): WorkspaceEntry[] | undefined {
  if (payload.status !== 'ok' || !Array.isArray(payload.workspaces)) return undefined
  const workspaces: WorkspaceEntry[] = []
  for (const value of payload.workspaces) {
    const workspace = parseWorkspace(value)
    if (!workspace) return undefined
    workspaces.push(workspace)
  }
  return workspaces
}

export async function loadIntegrationWorkspaces(
  baseUrl: string,
  cookie: string,
): Promise<IntegrationWorkspaceLoad> {
  const result = await requestServer(baseUrl, '/v1/workbench/workbenches', cookie)
  if (result.kind === 'redirect') return result
  if (result.kind === 'error') return result
  if (result.kind === 'cancelled') {
    return { kind: 'error', error: integrationFailure('timeout', '请求超时，请稍后重试。') }
  }
  const workspaces = parseWorkspaces(result.data)
  return workspaces
    ? { kind: 'data', workspaces }
    : {
        kind: 'error',
        error: integrationFailure('invalid-response', '工作空间列表响应无法解析，请稍后重试。'),
      }
}
