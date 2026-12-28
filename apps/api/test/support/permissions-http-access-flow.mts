import assert from 'node:assert/strict'
import { identityConfig } from './identity-http-fixtures.mts'
import {
  assertInvalidInput,
  assertProjectForbidden,
  assertWorkbenchForbidden,
  listProjects,
  listWorkbenches,
  projectNames,
  projectsPath,
  workbenchForbiddenBody,
  workbenchSummaries,
  type PermissionContext,
  type WorkspaceEntry,
} from './permissions-http-flow.mts'
import { verifyProbesAndAudit } from './permissions-http-probe-flow.mts'
import { projectNamesByWorkbench, workspaceNames, type PermissionData } from './permissions-http-setup.mts'

type OverviewExpectation = {
  workspaceId: string
  workspaceName: string
  workbenches: Record<string, string[]>
}

function assertOverview(workspaces: WorkspaceEntry[], expected: OverviewExpectation): void {
  assert.equal(workspaces.length, 1)
  const workspace = workspaces[0]
  assert.ok(workspace)
  assert.equal(workspace.id, expected.workspaceId)
  assert.equal(workspace.name, expected.workspaceName)
  assert.ok(workspace.workbenches.length > 0)
  assert.deepEqual(workbenchSummaries(workspaces), {
    [expected.workspaceId]: Object.keys(expected.workbenches).sort(),
  })
  for (const entry of workspace.workbenches) {
    assert.equal(entry.canWrite, true)
    assert.deepEqual(projectNames(entry.projects), [...expected.workbenches[entry.workbench]!].sort())
    for (const project of entry.projects) assert.equal(project.canWrite, true)
  }
}

type OverviewAccount = 'ic' | 'cy' | 'jm' | 'multi'

async function assertOwnOverview(
  ctx: PermissionContext,
  data: PermissionData,
  account: OverviewAccount,
  expected: OverviewExpectation,
): Promise<void> {
  const workspaces = await listWorkbenches(ctx, data.accounts[account].cookie)
  assertOverview(workspaces, expected)
}

async function verifyOwnOverviews(ctx: PermissionContext, data: PermissionData): Promise<void> {
  await assertOwnOverview(ctx, data, 'ic', {
    workspaceId: data.workspaces.ic,
    workspaceName: workspaceNames.ic,
    workbenches: { ic: [projectNamesByWorkbench.icExisting] },
  })
  await assertOwnOverview(ctx, data, 'cy', {
    workspaceId: data.workspaces.cy,
    workspaceName: workspaceNames.cy,
    workbenches: { cy: [projectNamesByWorkbench.cyOwned] },
  })
  await assertOwnOverview(ctx, data, 'jm', {
    workspaceId: data.workspaces.jm,
    workspaceName: workspaceNames.jm,
    workbenches: { jm: [projectNamesByWorkbench.jmOwned] },
  })
  await assertOwnOverview(ctx, data, 'multi', {
    workspaceId: data.workspaces.multi,
    workspaceName: workspaceNames.multi,
    workbenches: {
      ic: [projectNamesByWorkbench.multiIc],
      cy: [projectNamesByWorkbench.multiCy],
      jm: [projectNamesByWorkbench.multiJm],
    },
  })
  await verifyOwnProjectListings(ctx, data)
}

async function verifyOwnProjectListings(ctx: PermissionContext, data: PermissionData): Promise<void> {
  const ownChecks = [
    {
      cookie: data.accounts.ic.cookie,
      workspaceId: data.workspaces.ic,
      workbench: 'ic',
      project: data.projects.ic,
    },
    {
      cookie: data.accounts.cy.cookie,
      workspaceId: data.workspaces.cy,
      workbench: 'cy',
      project: data.projects.cy,
    },
    {
      cookie: data.accounts.jm.cookie,
      workspaceId: data.workspaces.jm,
      workbench: 'jm',
      project: data.projects.jm,
    },
    {
      cookie: data.accounts.multi.cookie,
      workspaceId: data.workspaces.multi,
      workbench: 'ic',
      project: data.projects.multiIc,
    },
    {
      cookie: data.accounts.multi.cookie,
      workspaceId: data.workspaces.multi,
      workbench: 'cy',
      project: data.projects.multiCy,
    },
    {
      cookie: data.accounts.multi.cookie,
      workspaceId: data.workspaces.multi,
      workbench: 'jm',
      project: data.projects.multiJm,
    },
  ]
  for (const check of ownChecks) {
    const listing = await listProjects(ctx, check.cookie, check.workspaceId, check.workbench)
    assert.equal(listing.canWrite, true)
    assert.deepEqual(projectNames(listing.projects), [check.project.name])
    assert.equal(listing.projects[0]?.id, check.project.id)
  }
}

async function verifyUnauthorizedWorkbenchReads(ctx: PermissionContext, data: PermissionData): Promise<void> {
  const { accounts, workspaces } = data
  const forbiddenCases = [
    { cookie: accounts.ic.cookie, path: projectsPath(workspaces.ic, 'cy') },
    { cookie: accounts.ic.cookie, path: projectsPath(workspaces.cy, 'cy') },
    { cookie: accounts.ic.cookie, path: projectsPath(workspaces.jm, 'jm') },
    { cookie: accounts.ic.cookie, path: projectsPath(workspaces.multi, 'ic') },
    { cookie: accounts.cy.cookie, path: projectsPath(workspaces.cy, 'ic') },
    { cookie: accounts.cy.cookie, path: projectsPath(workspaces.ic, 'ic') },
    { cookie: accounts.jm.cookie, path: projectsPath(workspaces.ic, 'ic') },
    { cookie: accounts.multi.cookie, path: projectsPath(workspaces.ic, 'ic') },
    { cookie: accounts.cy.cookie, path: projectsPath(workspaces.multi, 'cy') },
  ]
  const forbiddenTexts = [
    workspaceNames.ic,
    workspaceNames.cy,
    workspaceNames.jm,
    workspaceNames.multi,
    projectNamesByWorkbench.icExisting,
    projectNamesByWorkbench.cyOwned,
    projectNamesByWorkbench.jmOwned,
    projectNamesByWorkbench.multiIc,
    projectNamesByWorkbench.multiCy,
    projectNamesByWorkbench.multiJm,
  ]
  for (const entry of forbiddenCases) {
    const response = await ctx.client.request(entry.path, { cookie: entry.cookie })
    assertWorkbenchForbidden(response, forbiddenTexts)
  }
  const missingWorkspace = await ctx.client.request(projectsPath('ws_missing', 'ic'), {
    cookie: accounts.ic.cookie,
  })
  assertWorkbenchForbidden(missingWorkspace, forbiddenTexts)
  const invalidWorkbench = await ctx.client.request(projectsPath(workspaces.ic, 'unknown'), {
    cookie: accounts.ic.cookie,
  })
  assertWorkbenchForbidden(invalidWorkbench, forbiddenTexts)
  assert.deepEqual(missingWorkspace.body, invalidWorkbench.body)
  const anonymous = await ctx.client.request(projectsPath(workspaces.ic, 'ic'))
  assert.equal(anonymous.status, 401)
  assert.equal((anonymous.body as { code?: string }).code, 'SESSION_REQUIRED')
}

async function verifyWorkspaceDetailDenial(ctx: PermissionContext, data: PermissionData): Promise<void> {
  const { accounts, workspaces } = data
  const foreign = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/roles`, {
    cookie: accounts.cy.cookie,
  })
  assert.equal(foreign.status, 403)
  assert.equal((foreign.body as { code?: string }).code, 'ROLE_FORBIDDEN')
  assert.equal(foreign.text.includes(workspaceNames.ic), false)
  assert.equal(foreign.text.includes(accounts.ic.email), false)
  const multiForeign = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/roles`, {
    cookie: accounts.multi.cookie,
  })
  assert.equal(multiForeign.status, 403)
  assert.equal(multiForeign.text.includes(workspaceNames.ic), false)
  const ownWorkspace = await ctx.client.request(`/v1/workspaces/${workspaces.cy}/roles`, {
    cookie: accounts.cy.cookie,
  })
  assert.equal(ownWorkspace.status, 200)
  const own = ownWorkspace.body as {
    workspace: { id: string; name: string }
    platformAdmin: boolean
    workbenches: {
      workbench: string
      entitlementId: string
      members: { userId: string; role: string }[]
    }[]
  }
  assert.deepEqual(own.workspace, { id: workspaces.cy, name: workspaceNames.cy })
  assert.equal(own.platformAdmin, false)
  assert.deepEqual(
    own.workbenches.map((entry) => ({ workbench: entry.workbench, members: entry.members })),
    [
      {
        workbench: 'cy',
        members: [{ userId: accounts.cy.userId, name: '合成 CY 负责人', role: 'admin' }],
      },
    ],
  )
}

async function verifyForgedProjects(ctx: PermissionContext, data: PermissionData): Promise<void> {
  const { accounts, workspaces, projects } = data
  const ownProjectPath = `${projectsPath(workspaces.ic, 'ic')}/${projects.ic.id}`
  const ownProject = await ctx.client.request(ownProjectPath, { cookie: accounts.ic.cookie })
  assert.equal(ownProject.status, 200)
  assert.equal(
    (ownProject.body as { project: { name: string } }).project.name,
    projectNamesByWorkbench.icExisting,
  )
  const foreignCyByIc = await ctx.client.request(`${projectsPath(workspaces.ic, 'ic')}/${projects.cy.id}`, {
    cookie: accounts.ic.cookie,
  })
  assertProjectForbidden(foreignCyByIc, [projectNamesByWorkbench.cyOwned, workspaceNames.cy])
  const foreignSameWorkbench = await ctx.client.request(
    `${projectsPath(workspaces.ic, 'ic')}/${projects.multiIc.id}`,
    { cookie: accounts.ic.cookie },
  )
  assertProjectForbidden(foreignSameWorkbench, [projectNamesByWorkbench.multiIc, workspaceNames.multi])
  const missingProject = await ctx.client.request(`${projectsPath(workspaces.ic, 'ic')}/prj_missing`, {
    cookie: accounts.ic.cookie,
  })
  assertProjectForbidden(missingProject)
  assert.deepEqual(foreignSameWorkbench.body, missingProject.body)
  assert.deepEqual(foreignCyByIc.body, missingProject.body)
  const wrongScope = await ctx.client.request(`${projectsPath(workspaces.cy, 'cy')}/${projects.cy.id}`, {
    cookie: accounts.ic.cookie,
  })
  assertWorkbenchForbidden(wrongScope, [projectNamesByWorkbench.cyOwned])
  assert.deepEqual(wrongScope.body, workbenchForbiddenBody)
  const forgedPatch = await ctx.client.request(`${projectsPath(workspaces.ic, 'ic')}/${projects.cy.id}`, {
    method: 'PATCH',
    cookie: accounts.ic.cookie,
    body: { name: '越权改名' },
  })
  assertProjectForbidden(forgedPatch, [projectNamesByWorkbench.cyOwned])
  const missingPatch = await ctx.client.request(`${projectsPath(workspaces.ic, 'ic')}/prj_missing`, {
    method: 'PATCH',
    cookie: accounts.ic.cookie,
    body: { name: '不存在改名' },
  })
  assertProjectForbidden(missingPatch)
  assert.deepEqual(forgedPatch.body, missingPatch.body)
  const cyListing = await listProjects(ctx, accounts.cy.cookie, workspaces.cy, 'cy')
  assert.equal(
    cyListing.projects.find((project) => project.id === projects.cy.id)?.name,
    projectNamesByWorkbench.cyOwned,
  )
}

async function verifyClientTampering(ctx: PermissionContext, data: PermissionData): Promise<void> {
  const { accounts, workspaces, projects, namespaces } = data
  const path = projectsPath(workspaces.ic, 'ic')
  const tamperBodies = [
    { name: '伪造项目', workspaceId: workspaces.cy },
    { name: '伪造项目', ownerNamespace: namespaces.ic },
    { name: '伪造项目', actorId: accounts.cy.userId },
    { name: '伪造项目', role: 'owner' },
    { name: '伪造项目', projectId: projects.cy.id },
    { name: '伪造项目', userId: accounts.cy.userId },
    { name: '伪造项目', clientId: identityConfig.clientId },
  ]
  for (const body of tamperBodies) {
    const response = await ctx.client.request(path, {
      method: 'POST',
      cookie: accounts.ic.cookie,
      body,
    })
    assertInvalidInput(response)
  }
  const blankName = await ctx.client.request(path, {
    method: 'POST',
    cookie: accounts.ic.cookie,
    body: { name: '   ' },
  })
  assertInvalidInput(blankName)
  const afterTamper = await listProjects(ctx, accounts.ic.cookie, workspaces.ic, 'ic')
  assert.deepEqual(projectNames(afterTamper.projects), [projectNamesByWorkbench.icExisting])
  const tamperedUpdate = await ctx.client.request(`${path}/${projects.ic.id}`, {
    method: 'PATCH',
    cookie: accounts.ic.cookie,
    body: { name: '篡改名称', ownerNamespace: namespaces.multiIc },
  })
  assertInvalidInput(tamperedUpdate)
  const afterUpdate = await listProjects(ctx, accounts.ic.cookie, workspaces.ic, 'ic')
  assert.equal(
    afterUpdate.projects.find((project) => project.id === projects.ic.id)?.name,
    projectNamesByWorkbench.icExisting,
  )
  await verifyRoleTampering(ctx, data)
}

async function verifyRoleTampering(ctx: PermissionContext, data: PermissionData): Promise<void> {
  const { accounts, workspaces } = data
  const roles = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/roles`, {
    cookie: accounts.ic.cookie,
  })
  assert.equal(roles.status, 200)
  const opening = (
    roles.body as { workbenches: { workbench: string; entitlementId: string }[] }
  ).workbenches.find((entry) => entry.workbench === 'ic')
  assert.ok(opening)
  const assignBody = {
    workbench: 'ic',
    entitlementId: opening.entitlementId,
    userId: accounts.ic.userId,
    role: 'viewer',
  }
  const tamperedRole = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/roles/assign`, {
    method: 'POST',
    cookie: accounts.ic.cookie,
    body: { ...assignBody, actorId: accounts.cy.userId },
  })
  assertInvalidInput(tamperedRole)
  const badRole = await ctx.client.request(`/v1/workspaces/${workspaces.ic}/roles/assign`, {
    method: 'POST',
    cookie: accounts.ic.cookie,
    body: { ...assignBody, role: 'superuser' },
  })
  assertInvalidInput(badRole)
}

export async function verifyFourIdentitiesAccess(
  ctx: PermissionContext,
  data: PermissionData,
): Promise<void> {
  await verifyOwnOverviews(ctx, data)
  await verifyUnauthorizedWorkbenchReads(ctx, data)
  await verifyWorkspaceDetailDenial(ctx, data)
  await verifyForgedProjects(ctx, data)
  await verifyClientTampering(ctx, data)
  await verifyProbesAndAudit(ctx, data)
}
