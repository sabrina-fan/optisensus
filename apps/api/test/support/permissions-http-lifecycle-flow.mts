import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { identityConfig } from './identity-http-fixtures.mts'
import {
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
  revokeEntitlement,
  updateMemberRole,
  type PermissionContext,
  type ProjectView,
  type WorkspaceEntry,
} from './permissions-http-flow.mts'
import { flowAdminRequest } from './platform-admin-http.mts'
import { projectNamesByWorkbench, workspaceNames, type PermissionData } from './permissions-http-setup.mts'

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
  const legacyCreate = await ctx.client.request(invitePath, {
    method: 'POST',
    cookie: accounts.ic.cookie,
    body: { email: accounts.invitee.email, role: 'viewer' },
  })
  assert.equal(legacyCreate.status, 404)
  const legacyList = await ctx.client.request('/v1/invitations', {
    cookie: accounts.invitee.cookie,
  })
  assert.equal(legacyList.status, 404)
  const legacyAccept = await ctx.client.request('/v1/invitations/inv_removed/accept', {
    method: 'POST',
    cookie: accounts.invitee.cookie,
  })
  assert.equal(legacyAccept.status, 404)
  return inviteMember(ctx, accounts.ic.cookie, workspaces.ic, accounts.invitee.email, 'viewer')
}

async function assertViewerRefresh(ctx: PermissionContext, data: PermissionData): Promise<WorkspaceEntry> {
  const workspaces = await listWorkbenches(ctx, data.accounts.invitee.cookie)
  assert.equal(workspaces.length, 1)
  const workspace = findWorkspace(workspaces, data.workspaces.ic)
  assert.equal(workspace.name, workspaceNames.ic)
  assert.ok(workspace.workbenches.every((entry) => entry.role === 'viewer'))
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
  assert.equal(invite.status, 404)
  const grant = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/entitlements`, {
    method: 'POST',
    cookie: accounts.invitee.cookie,
    body: { workbench: 'cy' },
  })
  assert.equal(grant.status, 404)
  const role = await ctx.client.request(
    `/v1/workspaces/${workspaces.ic}/members/${accounts.invitee.userId}`,
    { method: 'PATCH', cookie: accounts.invitee.cookie, body: { role: 'owner' } },
  )
  assert.equal(role.status, 404)
  const remove = await ctx.client.request(
    `/v1/workspaces/${workspaces.ic}/members/${accounts.invitee.userId}`,
    { method: 'DELETE', cookie: accounts.invitee.cookie },
  )
  assert.equal(remove.status, 404)
  const opening = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/roles/opening`, {
    method: 'POST',
    cookie: accounts.invitee.cookie,
    body: { workbench: 'cy', entitlementId: null },
  })
  assert.equal(opening.status, 403)
}

async function promoteInvitee(ctx: PermissionContext, data: PermissionData): Promise<void> {
  const { accounts, workspaces } = data
  const state = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/roles`, {
    cookie: accounts.ic.cookie,
  })
  assert.equal(state.status, 200)
  const opening = (
    state.body as { workbenches: { workbench: string; entitlementId: string }[] }
  ).workbenches.find((entry) => entry.workbench === 'ic')
  assert.ok(opening)
  const assignBody = {
    workbench: 'ic',
    entitlementId: opening.entitlementId,
    userId: accounts.invitee.userId,
    role: 'member',
  }
  const tampered = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/roles/assign`, {
    method: 'POST',
    cookie: accounts.ic.cookie,
    body: { ...assignBody, actorId: accounts.cy.userId },
  })
  assertInvalidInput(tampered)
  const promoted = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/roles/assign`, {
    method: 'POST',
    cookie: accounts.ic.cookie,
    body: assignBody,
  })
  assert.equal(promoted.status, 200)
  assert.partialDeepStrictEqual(promoted.body, {
    workbench: 'ic',
    targetUserId: accounts.invitee.userId,
    before: 'viewer',
    role: 'member',
  })
}

export async function promoteMemberAndCreateProject(
  ctx: PermissionContext,
  data: PermissionData,
): Promise<ProjectView> {
  const { accounts, workspaces } = data
  await promoteInvitee(ctx, data)
  const workspacesAfter = await listWorkbenches(ctx, accounts.invitee.cookie)
  const workspace = findWorkspace(workspacesAfter, workspaces.ic)
  assert.equal(workbenchEntry(workspace, 'ic').role, 'member')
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
  assert.equal(memberManage.status, 404)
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
  await updateMemberRole(ctx, accounts.ic.cookie, workspaces.ic, accounts.invitee.userId, 'member')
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
  const roles = await flowAdminRequest(ctx, `/v1/workspaces/${workspaces.ic}/roles`)
  assert.equal(roles.status, 200)
  const icOpening = (
    roles.body as { workbenches: { workbench: string; entitlementId: string }[] }
  ).workbenches.find((entry) => entry.workbench === 'ic')
  assert.ok(icOpening)
  const adminDenied = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/roles/opening`, {
    method: 'POST',
    cookie: accounts.ic.cookie,
    body: { workbench: 'ic', entitlementId: icOpening.entitlementId },
  })
  assert.equal(adminDenied.status, 403)
  await revokeEntitlement(ctx, accounts.ic.cookie, workspaces.ic, 'ic')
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
  const stale = await flowAdminRequest(ctx, `/v1/workspaces/${workspaces.ic}/roles/opening`, {
    method: 'POST',
    body: { workbench: 'ic', entitlementId: icOpening.entitlementId },
  })
  assert.equal(stale.status, 409)
  assert.equal((stale.body as { code?: string }).code, 'ROLE_STATE_CHANGED')
}
