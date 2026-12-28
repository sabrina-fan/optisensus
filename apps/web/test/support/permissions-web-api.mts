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

const owners = new Map<string, string>()

async function lookupUserId(apiBase: string, email: string): Promise<string> {
  const found = await permissionApiRequest(apiBase, '/v1/admin/role-spaces/lookup', {
    method: 'POST',
    admin: true,
    body: { email },
  })
  assert.equal(found.status, 200, found.text)
  return (found.body.user as { id: string }).id
}

async function roleState(apiBase: string, workspaceId: string) {
  const state = await permissionApiRequest(apiBase, `/v1/workspaces/${workspaceId}/roles`, {
    admin: true,
  })
  assert.equal(state.status, 200, state.text)
  return state.body.workbenches as {
    workbench: string
    entitlementId: string
    members: { userId: string; role: string }[]
  }[]
}

function scopedRole(role: string): 'admin' | 'member' | 'viewer' {
  if (role === 'owner' || role === 'admin') return 'admin'
  if (role === 'member') return 'member'
  if (role === 'viewer') return 'viewer'
  throw new Error(`未知角色: ${role}`)
}

async function assignAll(
  apiBase: string,
  workspaceId: string,
  userId: string,
  role: 'admin' | 'member' | 'viewer' | null,
): Promise<void> {
  for (const opening of await roleState(apiBase, workspaceId)) {
    const assigned = await permissionApiRequest(apiBase, `/v1/workspaces/${workspaceId}/roles/assign`, {
      method: 'POST',
      admin: true,
      body: {
        workbench: opening.workbench,
        entitlementId: opening.entitlementId,
        userId,
        role,
      },
    })
    assert.equal(assigned.status, 200, assigned.text)
  }
}

export async function createWorkspace(apiBase: string, ownerEmail: string, name: string): Promise<string> {
  const created = await permissionApiRequest(apiBase, '/v1/admin/role-spaces', {
    method: 'POST',
    admin: true,
    body: { name },
  })
  assert.equal(created.status, 201, created.text)
  const id = (created.body.workspace as { id: string }).id
  owners.set(id, ownerEmail)
  await lookupUserId(apiBase, ownerEmail)
  return id
}

export async function grantEntitlement(
  apiBase: string,
  _cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<string> {
  const granted = await permissionApiRequest(apiBase, `/v1/workspaces/${workspaceId}/roles/opening`, {
    method: 'POST',
    admin: true,
    body: { workbench, entitlementId: null },
  })
  assert.equal(granted.status, 200, granted.text)
  const entitlement = granted.body as { ownerNamespace: string; entitlementId: string }
  assert.match(entitlement.ownerNamespace, /^ns_[a-f0-9]{32}$/u)
  const ownerEmail = owners.get(workspaceId)
  if (ownerEmail) {
    const ownerId = await lookupUserId(apiBase, ownerEmail)
    const assigned = await permissionApiRequest(apiBase, `/v1/workspaces/${workspaceId}/roles/assign`, {
      method: 'POST',
      admin: true,
      body: {
        workbench,
        entitlementId: entitlement.entitlementId,
        userId: ownerId,
        role: 'admin',
      },
    })
    assert.equal(assigned.status, 200, assigned.text)
  }
  return entitlement.ownerNamespace
}

export async function revokeEntitlement(
  apiBase: string,
  _cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<void> {
  const opening = (await roleState(apiBase, workspaceId)).find((item) => item.workbench === workbench)
  assert.ok(opening, `工作台未开通: ${workbench}`)
  const revoked = await permissionApiRequest(apiBase, `/v1/workspaces/${workspaceId}/roles/opening`, {
    method: 'POST',
    admin: true,
    body: { workbench, entitlementId: opening.entitlementId },
  })
  assert.equal(revoked.status, 200, revoked.text)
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
  assert.equal(created.status, 201, created.text)
  return created.body.project as ProjectView
}

export async function listProjects(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<{ canWrite: boolean; projects: ProjectView[] }> {
  const listed = await permissionApiRequest(apiBase, projectsPath(workspaceId, workbench), { cookie })
  assert.equal(listed.status, 200, listed.text)
  return {
    canWrite: Boolean(listed.body.canWrite),
    projects: listed.body.projects as ProjectView[],
  }
}

export async function assignMemberByEmail(
  apiBase: string,
  workspaceId: string,
  email: string,
  role: string,
): Promise<string> {
  const userId = await lookupUserId(apiBase, email)
  await assignAll(apiBase, workspaceId, userId, scopedRole(role))
  return userId
}

export async function inviteMember(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  email: string,
  role: string,
): Promise<string> {
  const actorState = await permissionApiRequest(apiBase, `/v1/workspaces/${workspaceId}/roles`, {
    cookie,
  })
  assert.equal(actorState.status, 200, actorState.text)
  const userId = await assignMemberByEmail(apiBase, workspaceId, email, role)
  return `inv_assign_${userId}`
}

export async function listInvitations(
  _apiBase: string,
  _cookie: string,
): Promise<{ id: string; workspaceName: string; role: string; status: string }[]> {
  return []
}

export async function acceptInvitation(
  _apiBase: string,
  _cookie: string,
  invitationId: string,
): Promise<void> {
  assert.match(invitationId, /^inv_assign_/u)
}

export async function updateMemberRole(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  userId: string,
  role: string,
): Promise<void> {
  const actorState = await permissionApiRequest(apiBase, `/v1/workspaces/${workspaceId}/roles`, {
    cookie,
  })
  assert.equal(actorState.status, 200, actorState.text)
  await assignAll(apiBase, workspaceId, userId, scopedRole(role))
}

export async function removeMember(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  userId: string,
): Promise<void> {
  const actorState = await permissionApiRequest(apiBase, `/v1/workspaces/${workspaceId}/roles`, {
    cookie,
  })
  assert.equal(actorState.status, 200, actorState.text)
  await assignAll(apiBase, workspaceId, userId, null)
}
