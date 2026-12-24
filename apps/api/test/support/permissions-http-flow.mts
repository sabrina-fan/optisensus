import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'

export const permissionInitialPassword = 'initial-Perm-2026!'
export const permissionChangedPassword = 'changed-Perm-2026!'

export type ActiveAccount = {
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

export type WorkbenchEntry = {
  workbench: string
  label: string
  canWrite: boolean
  projects: ProjectView[]
}

export type WorkspaceEntry = {
  id: string
  name: string
  role: string
  workbenches: WorkbenchEntry[]
}

export type PermissionContext = FlowContext

export async function createActiveAccount(
  ctx: PermissionContext,
  email: string,
  name: string,
): Promise<ActiveAccount> {
  const created = await ctx.client.request('/v1/admin/users', {
    method: 'POST',
    admin: ctx.adminToken,
    body: { email, name, password: permissionInitialPassword },
  })
  assert.equal(created.status, 201)
  const userId = (created.body as { user: { id: string } }).user.id
  const first = await ctx.client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password: permissionInitialPassword },
  })
  assert.equal(first.status, 200)
  const firstSession = ctx.client.sessionFrom(first)
  const changed = await ctx.client.request('/api/auth/change-password', {
    method: 'POST',
    cookie: firstSession.cookie,
    body: { currentPassword: permissionInitialPassword, newPassword: permissionChangedPassword },
  })
  assert.equal(changed.status, 200)
  const second = await ctx.client.request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password: permissionChangedPassword },
  })
  assert.equal(second.status, 200)
  return { email, userId, cookie: ctx.client.sessionFrom(second).cookie }
}

export async function createWorkspace(
  ctx: PermissionContext,
  name: string,
  ownerEmail: string,
): Promise<string> {
  const created = await ctx.client.request('/v1/admin/workspaces', {
    method: 'POST',
    admin: ctx.adminToken,
    body: { name, ownerEmail },
  })
  assert.equal(created.status, 201)
  const body = created.body as {
    workspace: { id: string; name: string }
    membership: { userId: string; role: string }
  }
  assert.equal(body.workspace.name, name)
  assert.equal(body.membership.role, 'owner')
  return body.workspace.id
}

export async function grantEntitlement(
  ctx: PermissionContext,
  cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<string> {
  const granted = await ctx.client.request(`/v1/workspaces/${workspaceId}/entitlements`, {
    method: 'POST',
    cookie,
    body: { workbench },
  })
  assert.equal(granted.status, 201)
  const body = granted.body as {
    entitlement: { workbench: string; label: string; ownerNamespace: string }
  }
  assert.equal(body.entitlement.workbench, workbench)
  assert.match(body.entitlement.ownerNamespace, /^ns_[a-f0-9]{32}$/u)
  assert.ok(body.entitlement.label.length > 0)
  return body.entitlement.ownerNamespace
}

export function projectsPath(workspaceId: string, workbench: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/projects`
}

export function probePath(workspaceId: string, workbench: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/platform-probe`
}

export async function createProject(
  ctx: PermissionContext,
  cookie: string,
  workspaceId: string,
  workbench: string,
  name: string,
): Promise<ProjectView> {
  const created = await ctx.client.request(projectsPath(workspaceId, workbench), {
    method: 'POST',
    cookie,
    body: { name },
  })
  assert.equal(created.status, 201)
  const body = created.body as { project: ProjectView }
  assert.equal(body.project.name, name)
  assert.equal(body.project.canWrite, true)
  assert.ok(body.project.id.startsWith('prj_'))
  return body.project
}

export async function listWorkbenches(ctx: PermissionContext, cookie: string): Promise<WorkspaceEntry[]> {
  const response = await ctx.client.request('/v1/workbench/workbenches', { cookie })
  assert.equal(response.status, 200)
  return (response.body as { workspaces: WorkspaceEntry[] }).workspaces
}

export type ProjectListing = { canWrite: boolean; projects: ProjectView[] }

export async function listProjects(
  ctx: PermissionContext,
  cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<ProjectListing> {
  const response = await ctx.client.request(projectsPath(workspaceId, workbench), { cookie })
  assert.equal(response.status, 200)
  const body = response.body as { canWrite: boolean; projects: ProjectView[] }
  return { canWrite: body.canWrite, projects: body.projects }
}

export function workbenchSummaries(workspaces: WorkspaceEntry[]): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  for (const workspace of workspaces) {
    result[workspace.id] = workspace.workbenches.map((entry) => entry.workbench).sort()
  }
  return result
}

export function projectNames(projects: ProjectView[]): string[] {
  return projects.map((project) => project.name).sort()
}

export const workbenchForbiddenBody = {
  code: 'WORKBENCH_FORBIDDEN',
  message: '无权访问该工作台',
} as const

export const projectForbiddenBody = {
  code: 'PROJECT_FORBIDDEN',
  message: '项目不存在或无权访问',
} as const

export const invalidInputBody = {
  code: 'INVALID_INPUT',
  message: '请求参数不合法',
} as const

export const roleForbiddenBody = {
  code: 'ROLE_FORBIDDEN',
  message: '当前角色无权执行该操作',
} as const

export function assertWorkbenchForbidden(
  response: ApiResponse,
  forbiddenTexts: readonly string[] = [],
): void {
  assert.equal(response.status, 403)
  assert.deepEqual(response.body, workbenchForbiddenBody)
  for (const text of forbiddenTexts) assert.ok(!response.text.includes(text))
}

export function assertProjectForbidden(response: ApiResponse, forbiddenTexts: readonly string[] = []): void {
  assert.equal(response.status, 403)
  assert.deepEqual(response.body, projectForbiddenBody)
  for (const text of forbiddenTexts) assert.ok(!response.text.includes(text))
}

export function assertInvalidInput(response: ApiResponse): void {
  assert.equal(response.status, 400)
  assert.deepEqual(response.body, invalidInputBody)
}

export function assertRoleForbidden(response: ApiResponse): void {
  assert.equal(response.status, 403)
  assert.deepEqual(response.body, roleForbiddenBody)
}

export async function inviteMember(
  ctx: PermissionContext,
  cookie: string,
  workspaceId: string,
  email: string,
  role: string,
): Promise<string> {
  const invited = await ctx.client.request(`/v1/workspaces/${workspaceId}/invitations`, {
    method: 'POST',
    cookie,
    body: { email, role },
  })
  assert.equal(invited.status, 201)
  const body = invited.body as { invitation: { id: string; email: string; role: string; status: string } }
  assert.equal(body.invitation.email, email)
  assert.equal(body.invitation.role, role)
  assert.equal(body.invitation.status, 'pending')
  assert.match(body.invitation.id, /^inv_/u)
  return body.invitation.id
}

export async function acceptInvitation(
  ctx: PermissionContext,
  cookie: string,
  invitationId: string,
): Promise<void> {
  const accepted = await ctx.client.request(`/v1/invitations/${invitationId}/accept`, {
    method: 'POST',
    cookie,
  })
  assert.equal(accepted.status, 200)
}
