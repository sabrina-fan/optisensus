import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import type { WebFlowContext } from './identity-flow.mts'
import { adminToken, identity, sessionSecret } from './identity-fixtures.mts'
import {
  acceptInvitation,
  createProject,
  grantEntitlement,
  inviteMember,
  listInvitations,
  listProjects,
  permissionApiRequest,
  probePath,
  projectsPath,
  removeMember,
  revokeEntitlement,
  updateMemberRole,
} from './permissions-web-api.mts'
import {
  assertBodyExcludes,
  assertDeniedPage,
  assertOverview,
  loginBrowserAccount,
} from './permissions-web-browser.mts'
import { checkViewerNavigation } from './permissions-web-creation.mts'
import {
  permissionEmails,
  permissionPasswords,
  permissionProjectNames,
  permissionScreenshot,
  permissionWorkspaceNames,
} from './permissions-web-fixtures.mts'
import type { WebPermissionData } from './permissions-web-setup.mts'

const workbenchForbidden = { code: 'WORKBENCH_FORBIDDEN', message: '无权访问该工作台' }

function icOverview(
  data: WebPermissionData,
  role: 'viewer' | 'member',
  workbenches: { key: 'ic' | 'cy'; projects: string[] }[],
) {
  const labels = { ic: 'IC 工作台', cy: 'CY 工作台' } as const
  return {
    workspaceId: data.workspaces.ic,
    workspaceName: permissionWorkspaceNames.ic,
    role,
    workbenches: workbenches.map((item) => ({
      workbench: item.key,
      label: labels[item.key],
      projectNames: item.projects,
    })),
  }
}

async function verifyInviteAndViewer(ctx: WebFlowContext, data: WebPermissionData): Promise<void> {
  const { page, webBase, apiBase } = ctx
  await loginBrowserAccount(page, webBase, permissionEmails.invitee)
  await page.goto(`${webBase}/workbench`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('workspace-empty')).toBeVisible()
  await permissionScreenshot(page, '08-invitee-no-workspace.png')
  const invitationId = await inviteMember(
    apiBase,
    data.accounts.ic.cookie,
    data.workspaces.ic,
    permissionEmails.invitee,
    'viewer',
  )
  const pending = await listInvitations(apiBase, data.accounts.invitee.cookie)
  expect(pending.length).toBe(1)
  expect(pending[0]).toMatchObject({
    id: invitationId,
    workspaceName: permissionWorkspaceNames.ic,
    role: 'viewer',
    status: 'pending',
  })
  await acceptInvitation(apiBase, data.accounts.invitee.cookie, invitationId)
  await page.reload({ waitUntil: 'networkidle' })
  await assertOverview(
    page,
    icOverview(data, 'viewer', [{ key: 'ic', projects: [permissionProjectNames.ic] }]),
  )
  await permissionScreenshot(page, '09-invitee-viewer.png')
  await page.goto(`${webBase}/workbench/ic?workspaceId=${encodeURIComponent(data.workspaces.ic)}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('detail-role')).toHaveAttribute('data-role', 'viewer')
  await expect(page.getByTestId('detail-permission')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('detail-permission')).toHaveText('只读')
  await permissionScreenshot(page, '10-invitee-viewer-detail.png')
  await checkViewerNavigation(page, data.projects.ic.id)
  const viewerCreate = await permissionApiRequest(apiBase, projectsPath(data.workspaces.ic, 'ic'), {
    method: 'POST',
    cookie: data.accounts.invitee.cookie,
    body: { name: '查看者越权项目' },
  })
  expect(viewerCreate.status).toBe(403)
  expect(viewerCreate.body).toEqual({
    code: 'ROLE_FORBIDDEN',
    message: '当前角色无权执行该操作',
  })
}

async function promoteAndCreateProject(ctx: WebFlowContext, data: WebPermissionData): Promise<void> {
  const { page, webBase, apiBase } = ctx
  await updateMemberRole(
    apiBase,
    data.accounts.ic.cookie,
    data.workspaces.ic,
    data.accounts.invitee.userId,
    'member',
  )
  await page.goto(`${webBase}/workbench`, { waitUntil: 'networkidle' })
  await assertOverview(
    page,
    icOverview(data, 'member', [{ key: 'ic', projects: [permissionProjectNames.ic] }]),
  )
  await permissionScreenshot(page, '11-invitee-member.png')
  await createProject(
    apiBase,
    data.accounts.invitee.cookie,
    data.workspaces.ic,
    'ic',
    permissionProjectNames.invited,
  )
  await page.reload({ waitUntil: 'networkidle' })
  await assertOverview(
    page,
    icOverview(data, 'member', [
      { key: 'ic', projects: [permissionProjectNames.ic, permissionProjectNames.invited] },
    ]),
  )
  await permissionScreenshot(page, '12-invitee-member-project.png')
}

async function verifyProbeBeforeRevoke(
  ctx: WebFlowContext,
  data: WebPermissionData,
  cyNamespace: string,
): Promise<void> {
  const before = ctx.observations.length
  const probed = await permissionApiRequest(ctx.apiBase, probePath(data.workspaces.ic, 'cy'), {
    cookie: data.accounts.invitee.cookie,
  })
  expect(probed.status).toBe(200)
  const probe = probed.body.probe as {
    service: string
    subject: Record<string, unknown>
  }
  expect(probe.service).toBe('platform-api')
  expect(probe.subject).toMatchObject({
    issuer: identity.issuer,
    audience: identity.audience,
    clientId: identity.clientId,
    environment: identity.environment,
    tenantId: identity.tenantId,
    ownerNamespace: cyNamespace,
    actorId: data.accounts.invitee.userId,
    scope: identity.scope,
  })
  expect(ctx.observations.length).toBe(before + 1)
  const latest = ctx.observations.at(-1)!
  expect(latest.claims.ownerNamespace).toBe(cyNamespace)
  expect(latest.claims.actorId).toBe(data.accounts.invitee.userId)
  expect(latest.claims.environment).toBe(identity.environment)
}

async function grantCyAndRefresh(ctx: WebFlowContext, data: WebPermissionData): Promise<string> {
  const { page, apiBase } = ctx
  const cyNamespace = await grantEntitlement(apiBase, data.accounts.ic.cookie, data.workspaces.ic, 'cy')
  await page.reload({ waitUntil: 'networkidle' })
  await assertOverview(
    page,
    icOverview(data, 'member', [
      { key: 'ic', projects: [permissionProjectNames.ic, permissionProjectNames.invited] },
      { key: 'cy', projects: [] },
    ]),
  )
  await permissionScreenshot(page, '13-invitee-cy-granted.png')
  await createProject(
    apiBase,
    data.accounts.invitee.cookie,
    data.workspaces.ic,
    'cy',
    permissionProjectNames.cyGranted,
  )
  await page.reload({ waitUntil: 'networkidle' })
  await assertOverview(
    page,
    icOverview(data, 'member', [
      { key: 'ic', projects: [permissionProjectNames.ic, permissionProjectNames.invited] },
      { key: 'cy', projects: [permissionProjectNames.cyGranted] },
    ]),
  )
  await permissionScreenshot(page, '14-invitee-cy-project.png')
  await verifyProbeBeforeRevoke(ctx, data, cyNamespace)
  return cyNamespace
}

async function verifyRevokedAccess(ctx: WebFlowContext, data: WebPermissionData): Promise<void> {
  const { page, webBase, apiBase } = ctx
  const observationsBefore = ctx.observations.length
  await revokeEntitlement(apiBase, data.accounts.ic.cookie, data.workspaces.ic, 'ic')
  await page.goto(`${webBase}/workbench`, { waitUntil: 'networkidle' })
  await assertOverview(
    page,
    icOverview(data, 'member', [{ key: 'cy', projects: [permissionProjectNames.cyGranted] }]),
  )
  await assertBodyExcludes(page, [permissionProjectNames.ic, permissionProjectNames.invited])
  await permissionScreenshot(page, '15-revoked-ic-overview.png')
  const forbidden = [permissionWorkspaceNames.ic, permissionProjectNames.ic, permissionProjectNames.invited]
  await page.goto(`${webBase}/workbench/ic?workspaceId=${encodeURIComponent(data.workspaces.ic)}`, {
    waitUntil: 'networkidle',
  })
  await assertDeniedPage(page, forbidden)
  await permissionScreenshot(page, '16-revoked-ic-denied.png')
  const icProbe = await permissionApiRequest(apiBase, probePath(data.workspaces.ic, 'ic'), {
    cookie: data.accounts.invitee.cookie,
  })
  expect(icProbe.status).toBe(403)
  expect(icProbe.body).toEqual(workbenchForbidden)
  const oldProjects = await listProjects(apiBase, data.accounts.cy.cookie, data.workspaces.cy, 'cy')
  expect(oldProjects.projects.map((project) => project.name)).toEqual([permissionProjectNames.cy])
  expect(ctx.observations.length).toBe(observationsBefore)
}

async function verifyRemovedMember(ctx: WebFlowContext, data: WebPermissionData): Promise<void> {
  const { page, webBase, apiBase } = ctx
  await removeMember(apiBase, data.accounts.ic.cookie, data.workspaces.ic, data.accounts.invitee.userId)
  await page.goto(`${webBase}/workbench`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('workspace-empty')).toBeVisible()
  await expect(page.getByTestId('workspace-item')).toHaveCount(0)
  await expect(page.getByTestId('workbench-link')).toHaveCount(0)
  await assertBodyExcludes(page, [
    ...Object.values(permissionWorkspaceNames),
    ...Object.values(permissionProjectNames),
  ])
  await permissionScreenshot(page, '17-invitee-member-removed.png')
  const observationsBefore = ctx.observations.length
  const cyProbe = await permissionApiRequest(apiBase, probePath(data.workspaces.ic, 'cy'), {
    cookie: data.accounts.invitee.cookie,
  })
  expect(cyProbe.status).toBe(403)
  expect(cyProbe.body).toEqual(workbenchForbidden)
  const cyRead = await permissionApiRequest(apiBase, projectsPath(data.workspaces.ic, 'cy'), {
    cookie: data.accounts.invitee.cookie,
  })
  expect(cyRead.status).toBe(403)
  expect(cyRead.body).toEqual(workbenchForbidden)
  expect(ctx.observations.length).toBe(observationsBefore)
}

function verifyAuditAndRedaction(ctx: WebFlowContext): void {
  const output = ctx.apiOutput()
  for (const reason of ['role_forbidden', 'entitlement_missing', 'membership_missing']) {
    expect(output, `审计日志应包含拒绝原因 ${reason}`).toContain(`"reason":"${reason}"`)
  }
  for (const action of [
    'invite_member',
    'accept_invitation',
    'update_member_role',
    'grant_entitlement',
    'revoke_entitlement',
    'remove_member',
    'create_project',
  ]) {
    expect(output, `审计日志应包含成功动作 ${action}`).toContain(`"action":"${action}"`)
  }
  for (const secret of [
    permissionPasswords.initial,
    permissionPasswords.changed,
    permissionPasswords.tampered,
    adminToken,
    sessionSecret,
    'PRIVATE KEY',
  ]) {
    expect(output, '业务日志不得包含口令、令牌或私钥').not.toContain(secret)
  }
  expect(ctx.blocked, '浏览器只应访问本机 Web 服务').toEqual([])
}

export async function verifyInvitationLifecycleWeb(
  ctx: WebFlowContext,
  data: WebPermissionData,
): Promise<void> {
  await verifyInviteAndViewer(ctx, data)
  await promoteAndCreateProject(ctx, data)
  const cyNamespace = await grantCyAndRefresh(ctx, data)
  assert.match(cyNamespace, /^ns_[a-f0-9]{32}$/u)
  await verifyRevokedAccess(ctx, data)
  await verifyRemovedMember(ctx, data)
  verifyAuditAndRedaction(ctx)
}
