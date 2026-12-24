import { createActiveAccount, createWorkspace, grantEntitlement } from './permissions-http-flow.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

export async function createPromptGroup(ctx: PermissionContext, label: string): Promise<SyntheticGroup> {
  const account = await createActiveAccount(ctx, `ic009-${label}@example.test`, `IC009 ${label}`)
  const workspaceId = await createWorkspace(ctx, `IC-009 ${label} 空间`, account.email)
  const namespace = await grantEntitlement(ctx, account.cookie, workspaceId, 'ic')
  return { account, workspaceId, namespace, workbench: 'ic' }
}

export function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}
