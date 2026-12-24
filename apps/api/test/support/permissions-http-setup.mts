import {
  createActiveAccount,
  createProject,
  createWorkspace,
  grantEntitlement,
  type ActiveAccount,
  type PermissionContext,
  type ProjectView,
} from './permissions-http-flow.mts'

export const workspaceNames = {
  ic: 'IC 空间',
  cy: 'CY 空间',
  jm: 'JM 空间',
  multi: '多工作台空间',
} as const

export const projectNamesByWorkbench = {
  icExisting: 'IC 既有项目',
  cyOwned: 'CY 专属项目',
  jmOwned: 'JM 专属项目',
  multiIc: '多工作台 IC 项目',
  multiCy: '多工作台 CY 项目',
  multiJm: '多工作台 JM 项目',
} as const

export type PermissionData = {
  accounts: {
    ic: ActiveAccount
    cy: ActiveAccount
    jm: ActiveAccount
    multi: ActiveAccount
    invitee: ActiveAccount
  }
  workspaces: { ic: string; cy: string; jm: string; multi: string }
  namespaces: {
    ic: string
    cy: string
    jm: string
    multiIc: string
    multiCy: string
    multiJm: string
  }
  projects: {
    ic: ProjectView
    cy: ProjectView
    jm: ProjectView
    multiIc: ProjectView
    multiCy: ProjectView
    multiJm: ProjectView
  }
}

async function createPermissionAccounts(ctx: PermissionContext): Promise<PermissionData['accounts']> {
  return {
    ic: await createActiveAccount(ctx, 'perm-ic-owner@example.test', '合成 IC 负责人'),
    cy: await createActiveAccount(ctx, 'perm-cy-owner@example.test', '合成 CY 负责人'),
    jm: await createActiveAccount(ctx, 'perm-jm-owner@example.test', '合成 JM 负责人'),
    multi: await createActiveAccount(ctx, 'perm-multi-owner@example.test', '合成多工作台负责人'),
    invitee: await createActiveAccount(ctx, 'perm-invitee@example.test', '合成受邀成员'),
  }
}

export async function preparePermissionsData(ctx: PermissionContext): Promise<PermissionData> {
  const accounts = await createPermissionAccounts(ctx)
  const { ic, cy, jm, multi } = accounts
  const wsIc = await createWorkspace(ctx, workspaceNames.ic, ic.email)
  const wsCy = await createWorkspace(ctx, workspaceNames.cy, cy.email)
  const wsJm = await createWorkspace(ctx, workspaceNames.jm, jm.email)
  const wsMulti = await createWorkspace(ctx, workspaceNames.multi, multi.email)
  const nsIc = await grantEntitlement(ctx, ic.cookie, wsIc, 'ic')
  const nsCy = await grantEntitlement(ctx, cy.cookie, wsCy, 'cy')
  const nsJm = await grantEntitlement(ctx, jm.cookie, wsJm, 'jm')
  const nsMultiIc = await grantEntitlement(ctx, multi.cookie, wsMulti, 'ic')
  const nsMultiCy = await grantEntitlement(ctx, multi.cookie, wsMulti, 'cy')
  const nsMultiJm = await grantEntitlement(ctx, multi.cookie, wsMulti, 'jm')
  const projectIc = await createProject(ctx, ic.cookie, wsIc, 'ic', projectNamesByWorkbench.icExisting)
  const projectCy = await createProject(ctx, cy.cookie, wsCy, 'cy', projectNamesByWorkbench.cyOwned)
  const projectJm = await createProject(ctx, jm.cookie, wsJm, 'jm', projectNamesByWorkbench.jmOwned)
  const projectMultiIc = await createProject(
    ctx,
    multi.cookie,
    wsMulti,
    'ic',
    projectNamesByWorkbench.multiIc,
  )
  const projectMultiCy = await createProject(
    ctx,
    multi.cookie,
    wsMulti,
    'cy',
    projectNamesByWorkbench.multiCy,
  )
  const projectMultiJm = await createProject(
    ctx,
    multi.cookie,
    wsMulti,
    'jm',
    projectNamesByWorkbench.multiJm,
  )
  return {
    accounts,
    workspaces: { ic: wsIc, cy: wsCy, jm: wsJm, multi: wsMulti },
    namespaces: {
      ic: nsIc,
      cy: nsCy,
      jm: nsJm,
      multiIc: nsMultiIc,
      multiCy: nsMultiCy,
      multiJm: nsMultiJm,
    },
    projects: {
      ic: projectIc,
      cy: projectCy,
      jm: projectJm,
      multiIc: projectMultiIc,
      multiCy: projectMultiCy,
      multiJm: projectMultiJm,
    },
  }
}
