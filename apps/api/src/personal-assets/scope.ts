import type { AccessResult } from '../access-policy.js'
import type { AccessGuard } from '../access-guard.js'
import { PERSONAL_ASSET_FAILURES, PersonalAssetError, type PersonalAssetErrorCode } from './errors.js'
import type { PersonalAssetContext } from './types.js'
import type { WorkbenchAccessService } from '../workbench-access.service.js'

export type PersonalAssetsRequestRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

export type PersonalAssetsScopeDeps = {
  workbench: WorkbenchAccessService
  guard: AccessGuard
}

function fieldsOf(context: PersonalAssetContext): Record<string, unknown> {
  return {
    userId: context.userId,
    workspaceId: context.workspaceId,
    workbench: context.workbench,
  }
}

function denialOf(error: PersonalAssetError): { status: number; message: string } {
  return PERSONAL_ASSET_FAILURES[error.code]
}

function denied(
  deps: PersonalAssetsScopeDeps,
  context: PersonalAssetContext,
  action: string,
  error: unknown,
): AccessResult {
  if (!(error instanceof PersonalAssetError)) throw error
  const failure = denialOf(error)
  return deps.guard.deny(
    action,
    'personal_asset_rule',
    { ...fieldsOf(context), code: error.code },
    { code: error.code, message: failure.message, status: failure.status },
  )
}

export async function withPersonalAssetsScope(
  deps: PersonalAssetsScopeDeps,
  route: PersonalAssetsRequestRoute,
  action: string,
  writable: boolean,
  operation: (context: PersonalAssetContext) => Promise<AccessResult>,
): Promise<AccessResult> {
  const authorized = await deps.workbench.authorizeScope(
    route.workspaceId,
    route.workbench,
    route.cookieHeader,
    action,
    writable,
  )
  if (authorized.workbench !== 'ic') {
    deps.guard.deny(
      action,
      'personal_assets_workbench_forbidden',
      { userId: authorized.userId, workspaceId: authorized.workspaceId, workbench: authorized.workbench },
      {
        code: 'PERSONAL_ASSETS_WORKBENCH_FORBIDDEN' satisfies PersonalAssetErrorCode,
        message: PERSONAL_ASSET_FAILURES.PERSONAL_ASSETS_WORKBENCH_FORBIDDEN.message,
        status: 403,
      },
    )
  }
  const context: PersonalAssetContext = {
    userId: authorized.userId,
    workspaceId: authorized.workspaceId,
    ownerNamespace: authorized.ownerNamespace,
    workbench: 'ic',
    canWrite: authorized.canWrite,
  }
  try {
    return await operation(context)
  } catch (error) {
    return denied(deps, context, action, error)
  }
}
