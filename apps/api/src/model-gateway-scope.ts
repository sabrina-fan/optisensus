import type { BudgetedCallScope } from './budgeted-call.service.js'
import type { ModelGatewayCaller } from './model-gateway.client.js'
import type { ModelRoute } from './model-route.js'
import type { WorkbenchAccessService } from './workbench-access.service.js'

export type ModelCallContext = {
  readonly caller: ModelGatewayCaller
  readonly scope: BudgetedCallScope
  readonly userId: string
}

export type AuthorizedModelCall = ModelCallContext & { readonly canWrite: boolean }

type AuthorizedIdentity = {
  readonly canWrite: boolean
  readonly workspaceId: string
  readonly workbench: string
  readonly ownerNamespace: string
  readonly userId: string
}

function callScopeOf(authorized: AuthorizedIdentity, projectId: string): AuthorizedModelCall {
  return {
    canWrite: authorized.canWrite,
    caller: { ownerNamespace: authorized.ownerNamespace, actorId: authorized.userId },
    scope: {
      workspaceId: authorized.workspaceId,
      ownerNamespace: authorized.ownerNamespace,
      workbench: authorized.workbench,
      projectId,
    },
    userId: authorized.userId,
  }
}

export async function authorizeModelCall(
  workbench: WorkbenchAccessService,
  route: ModelRoute,
  action: string,
  writable: boolean,
): Promise<AuthorizedModelCall> {
  const authorized = await workbench.authorizeScope(
    route.workspaceId,
    route.workbench,
    route.cookieHeader,
    action,
    writable,
  )
  return callScopeOf(authorized, '')
}

export async function authorizeProjectCall(
  workbench: WorkbenchAccessService,
  route: {
    readonly workspaceId: string
    readonly workbench: string
    readonly projectId: string
    readonly cookieHeader: string | undefined
  },
  action: string,
): Promise<{
  readonly scope: Awaited<ReturnType<WorkbenchAccessService['authorizeProjectScope']>>
  readonly call: AuthorizedModelCall
}> {
  const scope = await workbench.authorizeProjectScope(
    {
      workspaceId: route.workspaceId,
      workbench: route.workbench,
      projectId: route.projectId,
      cookieHeader: route.cookieHeader,
      action,
    },
    true,
  )
  return { scope, call: callScopeOf(scope, scope.project.id) }
}

export function registrationScopeOf(scope: {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly project: { readonly id: string }
}): { readonly workspaceId: string; readonly ownerNamespace: string; readonly projectId: string } {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    projectId: scope.project.id,
  }
}
