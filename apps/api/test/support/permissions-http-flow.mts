import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { flowAdminRequest } from './platform-admin-http.mts'

const permissionInitialPassword = 'initial-Perm-2026!'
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

type WorkbenchEntry = {
  workbench: string
  label: string
  role?: string | null
  entitlementId?: string
  canConfigure?: boolean
  canWrite: boolean
  projects: ProjectView[]
}

export type WorkspaceEntry = {
  id: string
  name: string
  workbenches: WorkbenchEntry[]
}

export type PermissionContext = FlowContext

const owners = new Map<string, string>()

export async function createActiveAccount(
  ctx: PermissionContext,
  email: string,
  name: string,
): Promise<ActiveAccount> {
  const created = await flowAdminRequest(ctx, '/v1/admin/users', {
    method: 'POST',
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

async function lookupUserId(ctx: PermissionContext, email: string): Promise<string> {
  const found = await flowAdminRequest(ctx, '/v1/admin/role-spaces/lookup', {
    method: 'POST',
    body: { email },
  })
  assert.equal(found.status, 200, found.text)
  return (found.body as { user: { id: string } }).user.id
}

async function roleState(ctx: PermissionContext, workspaceId: string) {
  const state = await flowAdminRequest(ctx, `/v1/workspaces/${workspaceId}/roles`)
  assert.equal(state.status, 200, state.text)
  return state.body as {
    workbenches: { workbench: string; entitlementId: string; members: { userId: string; role: string }[] }[]
  }
}

function scopedRole(role: string): 'admin' | 'member' | 'viewer' {
  if (role === 'owner' || role === 'admin') return 'admin'
  if (role === 'member') return 'member'
  if (role === 'viewer') return 'viewer'
  throw new Error(`未知角色: ${role}`)
}

async function assignAll(
  ctx: PermissionContext,
  workspaceId: string,
  userId: string,
  role: 'admin' | 'member' | 'viewer' | null,
): Promise<void> {
  const state = await roleState(ctx, workspaceId)
  for (const opening of state.workbenches) {
    const assigned = await flowAdminRequest(ctx, `/v1/workspaces/${workspaceId}/roles/assign`, {
      method: 'POST',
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

export async function createWorkspace(
  ctx: PermissionContext,
  name: string,
  ownerEmail: string,
): Promise<string> {
  const created = await flowAdminRequest(ctx, '/v1/admin/role-spaces', {
    method: 'POST',
    body: { name },
  })
  assert.equal(created.status, 201, created.text)
  const body = created.body as { workspace: { id: string; name: string } }
  assert.equal(body.workspace.name, name)
  owners.set(body.workspace.id, ownerEmail)
  await lookupUserId(ctx, ownerEmail)
  return body.workspace.id
}

// 以创建时的命名空间固定开通号，旧场景不能在重开后自动绑定新账户。
const openingIds = new Map<string, string>()

export function openingIdFor(namespace: string): string {
  const id = openingIds.get(namespace)
  assert.ok(id, '测试场景未记录开通号')
  return id
}

export async function grantEntitlement(
  ctx: PermissionContext,
  _cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<string> {
  const granted = await flowAdminRequest(ctx, `/v1/workspaces/${workspaceId}/roles/opening`, {
    method: 'POST',
    body: { workbench, entitlementId: null },
  })
  assert.equal(granted.status, 200, granted.text)
  const body = granted.body as { ownerNamespace: string; entitlementId: string }
  assert.match(body.ownerNamespace, /^ns_[a-f0-9]{32}$/u)
  assert.ok(body.entitlementId)
  openingIds.set(body.ownerNamespace, body.entitlementId)
  const ownerEmail = owners.get(workspaceId)
  if (ownerEmail) {
    const ownerId = await lookupUserId(ctx, ownerEmail)
    const assigned = await flowAdminRequest(ctx, `/v1/workspaces/${workspaceId}/roles/assign`, {
      method: 'POST',
      body: {
        workbench,
        entitlementId: body.entitlementId,
        userId: ownerId,
        role: 'admin',
      },
    })
    assert.equal(assigned.status, 200, assigned.text)
  }
  return body.ownerNamespace
}

export async function revokeEntitlement(
  ctx: PermissionContext,
  _cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<void> {
  const state = await roleState(ctx, workspaceId)
  const opening = state.workbenches.find((item) => item.workbench === workbench)
  assert.ok(opening, `工作台未开通: ${workbench}`)
  const revoked = await flowAdminRequest(ctx, `/v1/workspaces/${workspaceId}/roles/opening`, {
    method: 'POST',
    body: { workbench, entitlementId: opening.entitlementId },
  })
  assert.equal(revoked.status, 200, revoked.text)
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
  assert.equal(created.status, 201, created.text)
  const body = created.body as { project: ProjectView }
  assert.equal(body.project.name, name)
  assert.equal(body.project.canWrite, true)
  assert.ok(body.project.id.startsWith('prj_'))
  return body.project
}

export async function listWorkbenches(ctx: PermissionContext, cookie: string): Promise<WorkspaceEntry[]> {
  const response = await ctx.client.request('/v1/workbench/workbenches', { cookie })
  assert.equal(response.status, 200, response.text)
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
  assert.equal(response.status, 200, response.text)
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
  const actorState = await ctx.client.request(`/v1/workspaces/${workspaceId}/roles`, { cookie })
  assert.equal(actorState.status, 200, actorState.text)
  const userId = await lookupUserId(ctx, email)
  await assignAll(ctx, workspaceId, userId, scopedRole(role))
  return `inv_assign_${userId}`
}

export async function acceptInvitation(
  ctx: PermissionContext,
  _cookie: string,
  invitationId: string,
): Promise<void> {
  assert.match(invitationId, /^inv_assign_/u)
  void ctx
}

export async function listInvitations(
  _ctx: PermissionContext,
  _cookie: string,
): Promise<{ id: string; workspaceName: string; role: string; status: string }[]> {
  return []
}

export async function updateMemberRole(
  ctx: PermissionContext,
  cookie: string,
  workspaceId: string,
  userId: string,
  role: string,
): Promise<void> {
  const actorState = await ctx.client.request(`/v1/workspaces/${workspaceId}/roles`, { cookie })
  assert.equal(actorState.status, 200, actorState.text)
  await assignAll(ctx, workspaceId, userId, scopedRole(role))
}

export async function removeMember(
  ctx: PermissionContext,
  cookie: string,
  workspaceId: string,
  userId: string,
): Promise<void> {
  const actorState = await ctx.client.request(`/v1/workspaces/${workspaceId}/roles`, { cookie })
  assert.equal(actorState.status, 200, actorState.text)
  await assignAll(ctx, workspaceId, userId, null)
}
