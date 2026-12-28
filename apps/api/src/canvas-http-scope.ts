import type { AccessResult } from './access-policy.js'
import type { AccessGuard } from './access-guard.js'
import { CanvasError } from './canvas/index.js'
import { canvasFailureByCode } from './canvas-http-policy.js'
import { PERSONAL_ASSET_FAILURES, PersonalAssetError } from './personal-assets/errors.js'
import type { WorkbenchAccessService, AuthorizedWorkbenchScope } from './workbench-access.service.js'

export type CanvasRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

export type CanvasHttpScope = AuthorizedWorkbenchScope & { workbench: 'ic' }

type CanvasHttpAccess = {
  guard: AccessGuard
  workbench: WorkbenchAccessService
}

type CanvasHttpOperation<T extends AccessResult> = {
  route: CanvasRoute
  action: string
  writable: boolean
  operation: (scope: CanvasHttpScope) => Promise<T>
}

export async function withCanvasScope<T extends AccessResult>(
  access: CanvasHttpAccess,
  { route, action, writable, operation }: CanvasHttpOperation<T>,
): Promise<T> {
  const { guard, workbench } = access
  const authorized = await workbench.authorizeScope(
    route.workspaceId,
    route.workbench,
    route.cookieHeader,
    action,
    writable,
  )
  if (authorized.workbench !== 'ic') {
    guard.deny(
      action,
      'canvas_workbench_forbidden',
      {
        userId: authorized.userId,
        workspaceId: authorized.workspaceId,
        workbench: authorized.workbench,
      },
      { code: 'CANVAS_WORKBENCH_FORBIDDEN', message: '画布仅属于 IC 工作台', status: 403 },
    )
  }
  const scope: CanvasHttpScope = { ...authorized, workbench: 'ic' }
  try {
    return await operation(scope)
  } catch (error) {
    if (error instanceof PersonalAssetError) {
      const failure = PERSONAL_ASSET_FAILURES[error.code]
      return guard.deny(
        action,
        'personal_asset_rule',
        {
          userId: scope.userId,
          workspaceId: scope.workspaceId,
          workbench: scope.workbench,
          code: error.code,
        },
        { code: error.code, ...failure },
      )
    }
    if (!(error instanceof CanvasError)) throw error
    const failure = canvasFailureByCode[error.code]
    return guard.deny(
      action,
      'canvas_rule',
      {
        userId: scope.userId,
        workspaceId: scope.workspaceId,
        workbench: scope.workbench,
        code: error.code,
      },
      { code: error.code, ...failure },
    )
  }
}
