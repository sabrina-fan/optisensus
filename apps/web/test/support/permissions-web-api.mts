import assert from 'node:assert/strict'
import { permissionPasswords } from './permissions-web-fixtures.mts'
import { ensurePlatformAdminSession } from './platform-admin-web.ts'

export type ApiResult = {
  status: number
  body: Record<string, unknown>
  text: string
  cookies: string[]
}

export type SessionAccount = {
  email: string
  userId: string
  cookie: string
}

export type ProjectView = {
  id: string
  name: string
  updatedAt: string
  canWrite: boolean
}

type RequestInput = {
  method?: string
  body?: unknown
  cookie?: string
  admin?: boolean
}

function requestHeaders(input: RequestInput): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (input.body !== undefined) headers['Content-Type'] = 'application/json'
  if (input.cookie) headers.Cookie = input.cookie
  return headers
}

function parseJsonObject(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // 非 JSON 响应按空对象处理。
  }
  return {}
}

export async function permissionApiRequest(
  apiBase: string,
  path: string,
  input: RequestInput = {},
): Promise<ApiResult> {
  const headers = requestHeaders(input)
  if (input.admin) headers.Cookie = (await ensurePlatformAdminSession(apiBase)).cookie
  const response = await fetch(`${apiBase}${path}`, {
    method: input.method ?? 'GET',
    headers,
    ...(input.body !== undefined ? { body: JSON.stringify(input.body) } : {}),
  })
  const text = await response.text()
  return {
    status: response.status,
    body: parseJsonObject(text),
    text,
    cookies: response.headers.getSetCookie(),
  }
}

function sessionCookie(result: ApiResult): string {
  const raw = result.cookies.find((value) => value.startsWith('better-auth.session_token='))
  assert.ok(raw, `响应应设置 Better Auth 会话 Cookie: ${result.cookies.join(' | ')}`)
  return raw.split(';', 1)[0]!
}

export async function createSessionAccount(
  apiBase: string,
  email: string,
  name: string,
): Promise<SessionAccount> {
  const created = await permissionApiRequest(apiBase, '/v1/admin/users', {
    method: 'POST',
    admin: true,
    body: { email, name, password: permissionPasswords.initial },
  })
  assert.equal(created.status, 201)
  const userId = (created.body.user as { id: string }).id
  const first = await permissionApiRequest(apiBase, '/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password: permissionPasswords.initial },
  })
  assert.equal(first.status, 200)
  const firstCookie = sessionCookie(first)
  const changed = await permissionApiRequest(apiBase, '/api/auth/change-password', {
    method: 'POST',
    cookie: firstCookie,
    body: {
      currentPassword: permissionPasswords.initial,
      newPassword: permissionPasswords.changed,
    },
  })
  assert.equal(changed.status, 200)
  const second = await permissionApiRequest(apiBase, '/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password: permissionPasswords.changed },
  })
  assert.equal(second.status, 200)
  return { email, userId, cookie: sessionCookie(second) }
}

export function projectsPath(workspaceId: string, workbench: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/projects`
}

export function probePath(workspaceId: string, workbench: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/platform-probe`
}

export async function createWorkspace(apiBase: string, ownerEmail: string, name: string): Promise<string> {
  const created = await permissionApiRequest(apiBase, '/v1/admin/workspaces', {
    method: 'POST',
    admin: true,
    body: { name, ownerEmail },
  })
  assert.equal(created.status, 201)
  return (created.body.workspace as { id: string }).id
}

export async function grantEntitlement(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<string> {
  const granted = await permissionApiRequest(apiBase, `/v1/workspaces/${workspaceId}/entitlements`, {
    method: 'POST',
    cookie,
    body: { workbench },
  })
  assert.equal(granted.status, 201)
  const entitlement = granted.body.entitlement as { ownerNamespace: string }
  assert.match(entitlement.ownerNamespace, /^ns_[a-f0-9]{32}$/u)
  return entitlement.ownerNamespace
}

export async function revokeEntitlement(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<void> {
  const revoked = await permissionApiRequest(
    apiBase,
    `/v1/workspaces/${workspaceId}/entitlements/${workbench}`,
    { method: 'DELETE', cookie },
  )
  assert.equal(revoked.status, 200)
}

export async function createProject(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  workbench: string,
  name: string,
): Promise<ProjectView> {
  const created = await permissionApiRequest(apiBase, projectsPath(workspaceId, workbench), {
    method: 'POST',
    cookie,
    body: { name },
  })
  assert.equal(created.status, 201)
  return created.body.project as ProjectView
}

export async function listProjects(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<{ canWrite: boolean; projects: ProjectView[] }> {
  const listed = await permissionApiRequest(apiBase, projectsPath(workspaceId, workbench), { cookie })
  assert.equal(listed.status, 200)
  return {
    canWrite: Boolean(listed.body.canWrite),
    projects: listed.body.projects as ProjectView[],
  }
}

export async function inviteMember(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  email: string,
  role: string,
): Promise<string> {
  const invited = await permissionApiRequest(apiBase, `/v1/workspaces/${workspaceId}/invitations`, {
    method: 'POST',
    cookie,
    body: { email, role },
  })
  assert.equal(invited.status, 201)
  return (invited.body.invitation as { id: string }).id
}

export async function listInvitations(
  apiBase: string,
  cookie: string,
): Promise<{ id: string; workspaceName: string; role: string; status: string }[]> {
  const listed = await permissionApiRequest(apiBase, '/v1/invitations', { cookie })
  assert.equal(listed.status, 200)
  return listed.body.invitations as { id: string; workspaceName: string; role: string; status: string }[]
}

export async function acceptInvitation(apiBase: string, cookie: string, invitationId: string): Promise<void> {
  const accepted = await permissionApiRequest(apiBase, `/v1/invitations/${invitationId}/accept`, {
    method: 'POST',
    cookie,
  })
  assert.equal(accepted.status, 200)
}

export async function updateMemberRole(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  userId: string,
  role: string,
): Promise<void> {
  const updated = await permissionApiRequest(apiBase, `/v1/workspaces/${workspaceId}/members/${userId}`, {
    method: 'PATCH',
    cookie,
    body: { role },
  })
  assert.equal(updated.status, 200)
}

export async function removeMember(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  userId: string,
): Promise<void> {
  const removed = await permissionApiRequest(apiBase, `/v1/workspaces/${workspaceId}/members/${userId}`, {
    method: 'DELETE',
    cookie,
  })
  assert.equal(removed.status, 200)
}
