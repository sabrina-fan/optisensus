import type { AccessResult } from '../access-policy.js'
import { AccessGuard } from '../access-guard.js'
import type { EditorRoute } from '../editor-http-support.js'
import type { WorkbenchAccessService, AuthorizedWorkbenchScope } from '../workbench-access.service.js'
import { deliveryFailureOf, EditorDeliveryError } from './errors.js'
import type { EditorDeliveryScope, HandoffScope } from './types.js'

export type DeliveryServiceScope = AuthorizedWorkbenchScope & {
  workbench: 'cy'
  projectId: string
}

export type DeliveryRoute = EditorRoute

export function handoffScopeOf(scope: DeliveryServiceScope): HandoffScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

export function deliveryScopeOf(scope: DeliveryServiceScope): EditorDeliveryScope {
  return { ...handoffScopeOf(scope), projectId: scope.projectId }
}

export type DeliveryAccess = {
  workbench: WorkbenchAccessService
  guard: AccessGuard
}

export async function withDeliveryScope<T extends AccessResult>(
  access: DeliveryAccess,
  route: DeliveryRoute,
  action: string,
  writable: boolean,
  operation: (scope: DeliveryServiceScope) => Promise<T>,
): Promise<T> {
  const { workbench, guard } = access
  const authorized = await workbench.authorizeProjectScope(
    {
      workspaceId: route.workspaceId,
      workbench: route.workbench,
      projectId: route.projectId,
      cookieHeader: route.cookieHeader,
      action,
    },
    writable,
  )
  if (authorized.workbench !== 'cy') {
    guard.deny(
      action,
      'delivery_workbench_forbidden',
      { userId: authorized.userId, workspaceId: authorized.workspaceId, workbench: authorized.workbench },
      { code: 'DELIVERY_WORKBENCH_FORBIDDEN', message: '成片与工程交接仅属于 CY 工作台', status: 403 },
    )
  }
  const scope: DeliveryServiceScope = {
    ...authorized,
    workbench: 'cy',
    projectId: authorized.project.id,
  }
  try {
    return await operation(scope)
  } catch (error) {
    if (!(error instanceof EditorDeliveryError)) throw error
    const failure = deliveryFailureOf(error)
    return guard.deny(
      action,
      failure.reason,
      {
        userId: scope.userId,
        workspaceId: scope.workspaceId,
        workbench: scope.workbench,
        projectId: scope.projectId,
        code: error.code,
      },
      { code: error.code, status: failure.status, message: failure.message },
    )
  }
}
