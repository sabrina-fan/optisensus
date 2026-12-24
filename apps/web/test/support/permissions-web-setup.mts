import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  type ProjectView,
  type SessionAccount,
} from './permissions-web-api.mts'
import {
  permissionEmails,
  permissionNames,
  permissionProjectNames,
  permissionWorkspaceNames,
} from './permissions-web-fixtures.mts'

export type WebPermissionData = {
  accounts: {
    ic: SessionAccount
    cy: SessionAccount
    jm: SessionAccount
    multi: SessionAccount
    invitee: SessionAccount
  }
  workspaces: { ic: string; cy: string; jm: string; multi: string }
  namespaces: { ic: string; cy: string; multiIc: string; multiCy: string; multiJm: string }
  projects: {
    ic: ProjectView
    cy: ProjectView
    jm: ProjectView
    multiIc: ProjectView
    multiCy: ProjectView
    multiJm: ProjectView
  }
}

type SingleWorkspace = {
  workspaceId: string
  namespace: string
  project: ProjectView
}

type MultiWorkspace = {
  workspaceId: string
  namespaces: { multiIc: string; multiCy: string; multiJm: string }
  projects: { multiIc: ProjectView; multiCy: ProjectView; multiJm: ProjectView }
}

async function createAccounts(apiBase: string): Promise<WebPermissionData['accounts']> {
  return {
    ic: await createSessionAccount(apiBase, permissionEmails.ic, permissionNames.ic),
    cy: await createSessionAccount(apiBase, permissionEmails.cy, permissionNames.cy),
    jm: await createSessionAccount(apiBase, permissionEmails.jm, permissionNames.jm),
    multi: await createSessionAccount(apiBase, permissionEmails.multi, permissionNames.multi),
    invitee: await createSessionAccount(apiBase, permissionEmails.invitee, permissionNames.invitee),
  }
}

async function setupSingleWorkspace(
  apiBase: string,
  account: SessionAccount,
  workspaceName: string,
  workbench: string,
  projectName: string,
): Promise<SingleWorkspace> {
  const workspaceId = await createWorkspace(apiBase, account.email, workspaceName)
  const namespace = await grantEntitlement(apiBase, account.cookie, workspaceId, workbench)
  const project = await createProject(apiBase, account.cookie, workspaceId, workbench, projectName)
  return { workspaceId, namespace, project }
}

async function setupMultiWorkspace(apiBase: string, account: SessionAccount): Promise<MultiWorkspace> {
  const workspaceId = await createWorkspace(apiBase, account.email, permissionWorkspaceNames.multi)
  const multiIc = await grantEntitlement(apiBase, account.cookie, workspaceId, 'ic')
  const multiCy = await grantEntitlement(apiBase, account.cookie, workspaceId, 'cy')
  const multiJm = await grantEntitlement(apiBase, account.cookie, workspaceId, 'jm')
  const multiIcProject = await createProject(
    apiBase,
    account.cookie,
    workspaceId,
    'ic',
    permissionProjectNames.multiIc,
  )
  const multiCyProject = await createProject(
    apiBase,
    account.cookie,
    workspaceId,
    'cy',
    permissionProjectNames.multiCy,
  )
  const multiJmProject = await createProject(
    apiBase,
    account.cookie,
    workspaceId,
    'jm',
    permissionProjectNames.multiJm,
  )
  return {
    workspaceId,
    namespaces: { multiIc, multiCy, multiJm },
    projects: { multiIc: multiIcProject, multiCy: multiCyProject, multiJm: multiJmProject },
  }
}

export async function prepareWebPermissions(apiBase: string): Promise<WebPermissionData> {
  const accounts = await createAccounts(apiBase)
  const ic = await setupSingleWorkspace(
    apiBase,
    accounts.ic,
    permissionWorkspaceNames.ic,
    'ic',
    permissionProjectNames.ic,
  )
  const cy = await setupSingleWorkspace(
    apiBase,
    accounts.cy,
    permissionWorkspaceNames.cy,
    'cy',
    permissionProjectNames.cy,
  )
  const jm = await setupSingleWorkspace(
    apiBase,
    accounts.jm,
    permissionWorkspaceNames.jm,
    'jm',
    permissionProjectNames.jm,
  )
  const multi = await setupMultiWorkspace(apiBase, accounts.multi)
  return {
    accounts,
    workspaces: {
      ic: ic.workspaceId,
      cy: cy.workspaceId,
      jm: jm.workspaceId,
      multi: multi.workspaceId,
    },
    namespaces: { ic: ic.namespace, cy: cy.namespace, ...multi.namespaces },
    projects: { ic: ic.project, cy: cy.project, jm: jm.project, ...multi.projects },
  }
}
