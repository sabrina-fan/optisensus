import assert from 'node:assert/strict'
import {
  assertInvalidInput,
  assertProjectForbidden,
  assertRoleForbidden,
  assertWorkbenchForbidden,
  grantEntitlement,
  listProjects,
  listWorkbenches,
  probePath,
  projectNames,
  projectsPath,
  removeMember,
  updateMemberRole,
  type PermissionContext,
  type ProjectView,
} from './permissions-http-flow.mts'
import { flowAdminRequest } from './platform-admin-http.mts'
import {
  assertProbeIdentity,
  findWorkspace,
  workbenchEntry,
  type EntitlementState,
} from './permissions-http-lifecycle-flow.mts'
import { projectNamesByWorkbench, type PermissionData } from './permissions-http-setup.mts'

export async function regrantFreshNamespace(
  ctx: PermissionContext,
  data: PermissionData,
  state: EntitlementState,
): Promise<{ namespace: string; project: ProjectView }> {
  const { accounts, workspaces } = data
  const namespace = await grantEntitlement(ctx, accounts.ic.cookie, workspaces.ic, 'ic')
  await updateMemberRole(ctx, accounts.ic.cookie, workspaces.ic, accounts.invitee.userId, 'member')
  assert.notEqual(namespace, state.oldIcNamespace)
  const workspacesAfter = await listWorkbenches(ctx, accounts.invitee.cookie)
  const workspace = findWorkspace(workspacesAfter, workspaces.ic)
  assert.deepEqual(workspace.workbenches.map((entry) => entry.workbench).sort(), ['cy', 'ic'])
  const icEntry = workbenchEntry(workspace, 'ic')
  assert.equal(icEntry.canWrite, true)
  assert.deepEqual(icEntry.projects, [])
  const oldProject = await ctx.client.request(
    `${projectsPath(workspaces.ic, 'ic')}/${state.memberProject.id}`,
    { cookie: accounts.invitee.cookie },
  )
  assertProjectForbidden(oldProject, ['受邀成员项目', projectNamesByWorkbench.icExisting])
  const missingProject = await ctx.client.request(`${projectsPath(workspaces.ic, 'ic')}/prj_missing`, {
    cookie: accounts.invitee.cookie,
  })
  assertProjectForbidden(missingProject)
  assert.deepEqual(oldProject.body, missingProject.body)
  const created = await ctx.client.request(projectsPath(workspaces.ic, 'ic'), {
    method: 'POST',
    cookie: accounts.invitee.cookie,
    body: { name: '重新开通项目' },
  })
  assert.equal(created.status, 201)
  const project = (created.body as { project: ProjectView }).project
  const listing = await listProjects(ctx, accounts.invitee.cookie, workspaces.ic, 'ic')
  assert.deepEqual(projectNames(listing.projects), ['重新开通项目'])
  const probe = await ctx.client.request(probePath(workspaces.ic, 'ic'), {
    cookie: accounts.invitee.cookie,
  })
  assertProbeIdentity(probe, namespace, accounts.invitee.userId)
  return { namespace, project }
}

export async function downgradeAndRemoveMember(
  ctx: PermissionContext,
  data: PermissionData,
  regranted: { namespace: string; project: ProjectView },
): Promise<void> {
  const { accounts, workspaces } = data
  await updateMemberRole(ctx, accounts.ic.cookie, workspaces.ic, accounts.invitee.userId, 'viewer')
  const afterDowngrade = await listWorkbenches(ctx, accounts.invitee.cookie)
  const workspace = findWorkspace(afterDowngrade, workspaces.ic)
  assert.ok(workspace.workbenches.every((entry) => entry.role === 'viewer'))
  for (const entry of workspace.workbenches) {
    assert.equal(entry.canWrite, false)
    assert.equal(entry.projects[0]?.canWrite, false)
  }
  assert.deepEqual(projectNames(workbenchEntry(workspace, 'ic').projects), ['重新开通项目'])
  const create = await ctx.client.request(projectsPath(workspaces.ic, 'cy'), {
    method: 'POST',
    cookie: accounts.invitee.cookie,
    body: { name: '降级后创建' },
  })
  assertRoleForbidden(create)
  const update = await ctx.client.request(`${projectsPath(workspaces.ic, 'ic')}/${regranted.project.id}`, {
    method: 'PATCH',
    cookie: accounts.invitee.cookie,
    body: { name: '降级后改名' },
  })
  assertRoleForbidden(update)
  const listing = await listProjects(ctx, accounts.invitee.cookie, workspaces.ic, 'ic')
  assert.deepEqual(projectNames(listing.projects), ['重新开通项目'])
  await removeMember(ctx, accounts.ic.cookie, workspaces.ic, accounts.invitee.userId)
  await verifyRemovedMemberDenied(ctx, data)
  await verifyLastOwnerGuard(ctx, data)
}

async function verifyRemovedMemberDenied(ctx: PermissionContext, data: PermissionData): Promise<void> {
  const { accounts, workspaces } = data
  const afterRemoval = await listWorkbenches(ctx, accounts.invitee.cookie)
  assert.deepEqual(afterRemoval, [])
  const probesBefore = ctx.probes.length
  const cyRead = await ctx.client.request(projectsPath(workspaces.ic, 'cy'), {
    cookie: accounts.invitee.cookie,
  })
  assertWorkbenchForbidden(cyRead)
  const cyProbe = await ctx.client.request(probePath(workspaces.ic, 'cy'), {
    cookie: accounts.invitee.cookie,
  })
  assertWorkbenchForbidden(cyProbe)
  assert.equal(ctx.probes.length, probesBefore)
  const ownSession = await ctx.client.request('/v1/workbench', {
    cookie: accounts.invitee.cookie,
  })
  assert.equal(ownSession.status, 200)
  const cyStill = await listWorkbenches(ctx, accounts.cy.cookie)
  assert.deepEqual(projectNames(workbenchEntry(findWorkspace(cyStill, workspaces.cy), 'cy').projects), [
    projectNamesByWorkbench.cyOwned,
  ])
}

async function verifyLastOwnerGuard(ctx: PermissionContext, data: PermissionData): Promise<void> {
  const { accounts, workspaces } = data
  const state = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/roles`, {
    cookie: accounts.ic.cookie,
  })
  assert.equal(state.status, 200)
  const opening = (
    state.body as { workbenches: { workbench: string; entitlementId: string }[] }
  ).workbenches.find((entry) => entry.workbench === 'ic')
  assert.ok(opening)
  const base = `/v1/workspaces/${workspaces.ic}/roles/assign`
  for (const role of ['viewer', null] as const) {
    const demoteSelf = await ctx.client.request(base, {
      method: 'POST',
      cookie: accounts.ic.cookie,
      body: {
        workbench: 'ic',
        entitlementId: opening.entitlementId,
        userId: accounts.ic.userId,
        role,
      },
    })
    assert.equal(demoteSelf.status, 403)
    assert.equal((demoteSelf.body as { code?: string }).code, 'ROLE_FORBIDDEN')
  }
  const legacy = await ctx.client.request(`/v1/workspaces/${workspaces.ic}`, {
    cookie: accounts.ic.cookie,
  })
  assert.equal(legacy.status, 404)
}

export async function verifyLifecycleAuditAndRedaction(
  ctx: PermissionContext,
  data: PermissionData,
): Promise<void> {
  const state = await flowAdminRequest(ctx, `/v1/workspaces/${data.workspaces.ic}/roles`)
  assert.equal(state.status, 200)
  const opening = (
    state.body as { workbenches: { workbench: string; entitlementId: string }[] }
  ).workbenches.find((entry) => entry.workbench === 'ic')
  assert.ok(opening)
  const invalidAssign = await flowAdminRequest(ctx, `/v1/workspaces/${data.workspaces.ic}/roles/assign`, {
    method: 'POST',
    body: {
      workbench: 'ic',
      entitlementId: opening.entitlementId,
      userId: data.accounts.invitee.userId,
      role: 'owner',
    },
  })
  assertInvalidInput(invalidAssign)
  const output = ctx.output()
  for (const reason of [
    'role_forbidden',
    'entitlement_missing',
    'project_not_found_or_unowned',
    'membership_missing',
    'identity_tampering',
    'invalid_input',
  ]) {
    assert.ok(output.includes(`"reason":"${reason}"`), `审计日志应包含拒绝原因 ${reason}`)
  }
  for (const action of ['roles.assign', 'roles.opening', 'roles.create']) {
    assert.ok(output.includes(`"action":"${action}"`), `审计日志应包含成功动作 ${action}`)
  }
  const forbiddenSecrets = [
    ctx.adminToken,
    ctx.sessionSecret,
    ctx.privatePem,
    'PRIVATE KEY',
    'initial-Perm-2026!',
    'changed-Perm-2026!',
    data.accounts.invitee.cookie.split('=', 2)[1]!,
    data.accounts.ic.cookie.split('=', 2)[1]!,
    ...ctx.probes.map((probe) => probe.token),
  ]
  for (const secret of forbiddenSecrets) {
    assert.ok(!output.includes(secret), '日志不得包含令牌、会话、口令或私钥')
  }
}
