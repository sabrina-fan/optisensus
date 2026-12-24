import type { ActiveAccount, PermissionContext } from './permissions-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
} from './permissions-http-flow.mts'

export type ExtensionHttpData = {
  accounts: {
    icOwner: ActiveAccount
    cyOwner: ActiveAccount
    jmOwner: ActiveAccount
    multiOwner: ActiveAccount
    member: ActiveAccount
    viewer: ActiveAccount
    failureOwner: ActiveAccount
  }
  workspaces: {
    ic: string
    cy: string
    jm: string
    multi: string
    failure: string
  }
  namespaces: {
    ic: string
    cy: string
    jm: string
    multiIc: string
    multiCy: string
    multiJm: string
    failureIc: string
  }
}

async function createExtensionAccounts(ctx: PermissionContext): Promise<ExtensionHttpData['accounts']> {
  return {
    icOwner: await createActiveAccount(ctx, 'ext-ic-owner@example.test', '扩展 IC 负责人'),
    cyOwner: await createActiveAccount(ctx, 'ext-cy-owner@example.test', '扩展 CY 负责人'),
    jmOwner: await createActiveAccount(ctx, 'ext-jm-owner@example.test', '扩展 JM 负责人'),
    multiOwner: await createActiveAccount(ctx, 'ext-multi-owner@example.test', '扩展多工作台负责人'),
    member: await createActiveAccount(ctx, 'ext-member@example.test', '扩展普通成员'),
    viewer: await createActiveAccount(ctx, 'ext-viewer@example.test', '扩展只读查看者'),
    failureOwner: await createActiveAccount(ctx, 'ext-failure@example.test', '扩展失败语义负责人'),
  }
}

async function createSingleWorkbenches(
  ctx: PermissionContext,
  accounts: ExtensionHttpData['accounts'],
): Promise<{
  workspaces: { ic: string; cy: string; jm: string }
  namespaces: { ic: string; cy: string; jm: string }
}> {
  const ic = await createWorkspace(ctx, '扩展 IC 空间', accounts.icOwner.email)
  const cy = await createWorkspace(ctx, '扩展 CY 空间', accounts.cyOwner.email)
  const jm = await createWorkspace(ctx, '扩展 JM 空间', accounts.jmOwner.email)
  return {
    workspaces: { ic, cy, jm },
    namespaces: {
      ic: await grantEntitlement(ctx, accounts.icOwner.cookie, ic, 'ic'),
      cy: await grantEntitlement(ctx, accounts.cyOwner.cookie, cy, 'cy'),
      jm: await grantEntitlement(ctx, accounts.jmOwner.cookie, jm, 'jm'),
    },
  }
}

async function grantMultiWorkbenches(
  ctx: PermissionContext,
  account: ActiveAccount,
  workspaceId: string,
): Promise<{ ic: string; cy: string; jm: string }> {
  return {
    ic: await grantEntitlement(ctx, account.cookie, workspaceId, 'ic'),
    cy: await grantEntitlement(ctx, account.cookie, workspaceId, 'cy'),
    jm: await grantEntitlement(ctx, account.cookie, workspaceId, 'jm'),
  }
}

async function prepareMembers(
  ctx: PermissionContext,
  accounts: ExtensionHttpData['accounts'],
  workspaceId: string,
): Promise<void> {
  const memberInvite = await inviteMember(
    ctx,
    accounts.icOwner.cookie,
    workspaceId,
    accounts.member.email,
    'member',
  )
  await acceptInvitation(ctx, accounts.member.cookie, memberInvite)
  const viewerInvite = await inviteMember(
    ctx,
    accounts.icOwner.cookie,
    workspaceId,
    accounts.viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, accounts.viewer.cookie, viewerInvite)
}

export async function prepareExtensionHttpData(ctx: PermissionContext): Promise<ExtensionHttpData> {
  const accounts = await createExtensionAccounts(ctx)
  const single = await createSingleWorkbenches(ctx, accounts)
  const multi = await createWorkspace(ctx, '扩展多工作台空间', accounts.multiOwner.email)
  const multiNamespaces = await grantMultiWorkbenches(ctx, accounts.multiOwner, multi)
  const failure = await createWorkspace(ctx, '扩展失败语义空间', accounts.failureOwner.email)
  const failureIc = await grantEntitlement(ctx, accounts.failureOwner.cookie, failure, 'ic')
  await prepareMembers(ctx, accounts, single.workspaces.ic)
  return {
    accounts,
    workspaces: { ...single.workspaces, multi, failure },
    namespaces: {
      ...single.namespaces,
      multiIc: multiNamespaces.ic,
      multiCy: multiNamespaces.cy,
      multiJm: multiNamespaces.jm,
      failureIc,
    },
  }
}
