import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { identityConfig } from './identity-http-fixtures.mts'
import {
  acceptInvitation,
  assertInvalidInput,
  assertRoleForbidden,
  assertWorkbenchForbidden,
  grantEntitlement,
  inviteMember,
  listProjects,
  listWorkbenches,
  probePath,
  projectNames,
  projectsPath,
  type PermissionContext,
  type ProjectView,
  type WorkspaceEntry,
} from './permissions-http-flow.mts'
import { projectNamesByWorkbench, workspaceNames, type PermissionData } from './permissions-http-setup.mts'

const workspaceForbiddenBody = { code: 'WORKSPACE_FORBIDDEN', message: '无权访问该工作空间' } as const
const invitationUnavailableBody = { code: 'INVITATION_NOT_FOUND', message: '邀请不存在或已失效' } as const

export function findWorkspace(workspaces: WorkspaceEntry[], workspaceId: string): WorkspaceEntry {
  const workspace = workspaces.find((item) => item.id === workspaceId)
  assert.ok(workspace, `应能看到工作空间 ${workspaceId}`)
  return workspace
}

export function workbenchEntry(workspace: WorkspaceEntry, workbench: string) {
  const entry = workspace.workbenches.find((item) => item.workbench === workbench)
  assert.ok(entry, `应能看到工作台 ${workbench}`)
  return entry
}

function assertWorkspaceForbidden(response: ApiResponse): void {
  assert.equal(response.status, 403)
  assert.deepEqual(response.body, workspaceForbiddenBody)
}

function assertInvitationUnavailable(response: ApiResponse): void {
  assert.equal(response.status, 404)
  assert.deepEqual(response.body, invitationUnavailableBody)
}

export function assertProbeIdentity(response: ApiResponse, ownerNamespace: string, actorId: string): void {
  assert.equal(response.status, 200)
  const body = response.body as {
    status: string
    probe: { service: string; subject: Record<string, unknown> }
  }
  assert.equal(body.status, 'ok')
  assert.equal(body.probe.service, 'platform-api')
  assert.equal(body.probe.subject.ownerNamespace, ownerNamespace)
  assert.equal(body.probe.subject.actorId, actorId)
  assert.equal(body.probe.subject.environment, 'test')
  assert.equal(body.probe.subject.clientId, identityConfig.clientId)
}

export async function verifyInvitationRules(ctx: PermissionContext, data: PermissionData): Promise<string> {
  const { accounts, workspaces } = data
  const invitePath = `/v1/workspaces/${workspaces.ic}/invitations`
  const unknown = await ctx.client.request(invitePath, {
    method: 'POST',
    cookie: accounts.ic.cookie,
    body: { email: 'unknown-invitee@example.test', role: 'viewer' },
  })
  assert.equal(unknown.status, 404)
  assert.equal((unknown.body as { code?: string }).code, 'ACCOUNT_NOT_FOUND')
  const outsider = await ctx.client.request(invitePath, {
    method: 'POST',
    cookie: accounts.invitee.cookie,
    body: { email: accounts.cy.email, role: 'viewer' },
  })
  assertWorkspaceForbidden(outsider)
  const invitationId = await inviteMember(
    ctx,
    accounts.ic.cookie,
    workspaces.ic,
    accounts.invitee.email,
    'viewer',
  )
  const duplicate = await ctx.client.request(invitePath, {
    method: 'POST',
    cookie: accounts.ic.cookie,
    body: { email: accounts.invitee.email, role: 'member' },
  })
  assert.equal(duplicate.status, 409)
  assert.equal((duplicate.body as { code?: string }).code, 'INVITATION_EXISTS')
  const wrongAccount = await ctx.client.request(`/v1/invitations/${invitationId}/accept`, {
    method: 'POST',
    cookie: accounts.cy.cookie,
  })
  assertInvitationUnavailable(wrongAccount)
  await assertPendingInvitationListed(ctx, data, invitationId)
  await acceptInvitation(ctx, accounts.invitee.cookie, invitationId)
  const accepted = await ctx.client.request(`/v1/invitations/${invitationId}/accept`, {
    method: 'POST',
    cookie: accounts.invitee.cookie,
  })
  assertInvitationUnavailable(accepted)
  const listAfter = await ctx.client.request('/v1/invitations', {
    cookie: accounts.invitee.cookie,
  })
  assert.equal(listAfter.status, 200)
  assert.deepEqual((listAfter.body as { invitations: unknown[] }).invitations, [])
  return invitationId
}

async function assertPendingInvitationListed(
  ctx: PermissionContext,
  data: PermissionData,
  invitationId: string,
): Promise<void> {
  const pending = await ctx.client.request('/v1/invitations', {
    cookie: data.accounts.invitee.cookie,
  })
  assert.equal(pending.status, 200)
  assert.deepEqual((pending.body as { invitations: unknown[] }).invitations, [
    {
      id: invitationId,
      workspaceId: data.workspaces.ic,
      workspaceName: workspaceNames.ic,
      role: 'viewer',
      status: 'pending',
    },
  ])
}

async function assertViewerRefresh(ctx: PermissionContext, data: PermissionData): Promise<WorkspaceEntry> {
  const workspaces = await listWorkbenches(ctx, data.accounts.invitee.cookie)
  assert.equal(workspaces.length, 1)
  const workspace = findWorkspace(workspaces, data.workspaces.ic)
  assert.equal(workspace.name, workspaceNames.ic)
  assert.equal(workspace.role, 'viewer')
  assert.deepEqual(
    workspace.workbenches.map((entry) => entry.workbench),
    ['ic'],
  )
  const ic = workbenchEntry(workspace, 'ic')
  assert.equal(ic.label, 'IC 工作台')
  assert.equal(ic.canWrite, false)
  assert.deepEqual(projectNames(ic.projects), [projectNamesByWorkbench.icExisting])
  assert.equal(ic.projects[0]?.canWrite, false)
  return workspace
}

export async function verifyViewerReadOnly(ctx: PermissionContext, data: PermissionData): Promise<void> {
  const { accounts, workspaces, projects } = data
  await assertViewerRefresh(ctx, data)
  const listing = await listProjects(ctx, accounts.invitee.cookie, workspaces.ic, 'ic')
  assert.equal(listing.canWrite, false)
  assert.deepEqual(projectNames(listing.projects), [projectNamesByWorkbench.icExisting])
  const create = await ctx.client.request(projectsPath(workspaces.ic, 'ic'), {
    method: 'POST',
    cookie: accounts.invitee.cookie,
    body: { name: '查看者越权项目' },
  })
  assertRoleForbidden(create)
  const update = await ctx.client.request(`${projectsPath(workspaces.ic, 'ic')}/${projects.ic.id}`, {
    method: 'PATCH',
    cookie: accounts.invitee.cookie,
    body: { name: '查看者越权改名' },
  })
  assertRoleForbidden(update)
  const after = await listProjects(ctx, accounts.invitee.cookie, workspaces.ic, 'ic')
  assert.deepEqual(projectNames(after.projects), [projectNamesByWorkbench.icExisting])
  const invite = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/invitations`, {
    method: 'POST',
    cookie: accounts.invitee.cookie,
    body: { email: accounts.cy.email, role: 'member' },
  })
  assertRoleForbidden(invite)
  const grant = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/entitlements`, {
    method: 'POST',
    cookie: accounts.invitee.cookie,
    body: { workbench: 'cy' },
  })
  assertRoleForbidden(grant)
  const role = await ctx.client.request(
    `/v1/workspaces/${workspaces.ic}/members/${accounts.invitee.userId}`,
    { method: 'PATCH', cookie: accounts.invitee.cookie, body: { role: 'owner' } },
  )
  assertRoleForbidden(role)
  const remove = await ctx.client.request(
    `/v1/workspaces/${workspaces.ic}/members/${accounts.invitee.userId}`,
    { method: 'DELETE', cookie: accounts.invitee.cookie },
  )
  assertRoleForbidden(remove)
}

export async function promoteMemberAndCreateProject(
  ctx: PermissionContext,
  data: PermissionData,
): Promise<ProjectView> {
  const { accounts, workspaces } = data
  const memberPath = `/v1/workspaces/${workspaces.ic}/members/${accounts.invitee.userId}`
  const tampered = await ctx.client.request(memberPath, {
    method: 'PATCH',
    cookie: accounts.ic.cookie,
    body: { role: 'member', actorId: accounts.cy.userId },
  })
  assertInvalidInput(tampered)
  const promoted = await ctx.client.request(memberPath, {
    method: 'PATCH',
    cookie: accounts.ic.cookie,
    body: { role: 'member' },
  })
  assert.equal(promoted.status, 200)
  assert.deepEqual((promoted.body as { membership: unknown }).membership, {
    workspaceId: workspaces.ic,
    userId: accounts.invitee.userId,
    role: 'member',
  })
  const workspacesAfter = await listWorkbenches(ctx, accounts.invitee.cookie)
  const workspace = findWorkspace(workspacesAfter, workspaces.ic)
  assert.equal(workspace.role, 'member')
  assert.equal(workbenchEntry(workspace, 'ic').canWrite, true)
  const created = await ctx.client.request(projectsPath(workspaces.ic, 'ic'), {
    method: 'POST',
    cookie: accounts.invitee.cookie,
    body: { name: '受邀成员项目' },
  })
  assert.equal(created.status, 201)
  const project = (created.body as { project: ProjectView }).project
  assert.equal(project.name, '受邀成员项目')
  assert.equal(project.canWrite, true)
  const listing = await listProjects(ctx, accounts.invitee.cookie, workspaces.ic, 'ic')
  assert.equal(listing.canWrite, true)
  assert.deepEqual(
    projectNames(listing.projects),
    [projectNamesByWorkbench.icExisting, '受邀成员项目'].sort(),
  )
  const memberManage = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/entitlements`, {
    method: 'POST',
    cookie: accounts.invitee.cookie,
    body: { workbench: 'cy' },
  })
  assertRoleForbidden(memberManage)
  return project
}

export type EntitlementState = {
  cyNamespace: string
  cyProject: ProjectView
  oldIcNamespace: string
  memberProject: ProjectView
}

export async function grantCyAndVerifyRefresh(
  ctx: PermissionContext,
  data: PermissionData,
  memberProject: ProjectView,
): Promise<EntitlementState> {
  const { accounts, workspaces } = data
  const cyNamespace = await grantEntitlement(ctx, accounts.ic.cookie, workspaces.ic, 'cy')
  const workspacesAfter = await listWorkbenches(ctx, accounts.invitee.cookie)
  const workspace = findWorkspace(workspacesAfter, workspaces.ic)
  assert.deepEqual(workspace.workbenches.map((entry) => entry.workbench).sort(), ['cy', 'ic'])
  const cyEntry = workbenchEntry(workspace, 'cy')
  assert.equal(cyEntry.label, 'CY 工作台')
  assert.equal(cyEntry.canWrite, true)
  assert.deepEqual(cyEntry.projects, [])
  const created = await ctx.client.request(projectsPath(workspaces.ic, 'cy'), {
    method: 'POST',
    cookie: accounts.invitee.cookie,
    body: { name: 'CY 新开通项目' },
  })
  assert.equal(created.status, 201)
  const cyProject = (created.body as { project: ProjectView }).project
  const cyListing = await listProjects(ctx, accounts.invitee.cookie, workspaces.ic, 'cy')
  assert.deepEqual(projectNames(cyListing.projects), ['CY 新开通项目'])
  const icListing = await listProjects(ctx, accounts.invitee.cookie, workspaces.ic, 'ic')
  assert.deepEqual(
    projectNames(icListing.projects),
    [projectNamesByWorkbench.icExisting, '受邀成员项目'].sort(),
  )
  const probe = await ctx.client.request(probePath(workspaces.ic, 'cy'), {
    cookie: accounts.invitee.cookie,
  })
  assertProbeIdentity(probe, cyNamespace, accounts.invitee.userId)
  return {
    cyNamespace,
    cyProject,
    oldIcNamespace: data.namespaces.ic,
    memberProject,
  }
}

export async function revokeIcStopsImmediately(
  ctx: PermissionContext,
  data: PermissionData,
  state: EntitlementState,
): Promise<void> {
  const { accounts, workspaces } = data
  const probesBefore = ctx.probes.length
  const revoked = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/entitlements/ic`, {
    method: 'DELETE',
    cookie: accounts.ic.cookie,
  })
  assert.equal(revoked.status, 200)
  assert.deepEqual(revoked.body, { status: 'ok' })
  const workspacesAfter = await listWorkbenches(ctx, accounts.invitee.cookie)
  const workspace = findWorkspace(workspacesAfter, workspaces.ic)
  assert.deepEqual(
    workspace.workbenches.map((entry) => entry.workbench),
    ['cy'],
  )
  assert.deepEqual(projectNames(workbenchEntry(workspace, 'cy').projects), ['CY 新开通项目'])
  const icRead = await ctx.client.request(projectsPath(workspaces.ic, 'ic'), {
    cookie: accounts.invitee.cookie,
  })
  assertWorkbenchForbidden(icRead)
  const oldProject = await ctx.client.request(
    `${projectsPath(workspaces.ic, 'ic')}/${state.memberProject.id}`,
    { cookie: accounts.invitee.cookie },
  )
  assertWorkbenchForbidden(oldProject)
  const probe = await ctx.client.request(probePath(workspaces.ic, 'ic'), {
    cookie: accounts.invitee.cookie,
  })
  assertWorkbenchForbidden(probe)
  assert.equal(ctx.probes.length, probesBefore)
  const revokeAgain = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/entitlements/ic`, {
    method: 'DELETE',
    cookie: accounts.ic.cookie,
  })
  assert.equal(revokeAgain.status, 404)
  assert.equal((revokeAgain.body as { code?: string }).code, 'ENTITLEMENT_NOT_FOUND')
}
