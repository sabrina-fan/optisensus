import type { WorkbenchKind, WorkspaceRole } from './kinds.mts'

export type ExtensionCaller = {
  readonly ownerNamespace: string
  readonly workbench: WorkbenchKind
  readonly role: WorkspaceRole
  readonly permissions: readonly string[]
}

export type ExtensionProgress = {
  readonly percent: number
  readonly message?: string
}

export type ExtensionAssetGrant = {
  readonly assetVersionId: string
  readonly url: string
  readonly expiresAt: string
}

export type ExtensionOutputReference = {
  readonly outputId: string
}

export type ExtensionExecutionContext = {
  readonly taskId: string
  readonly attemptId: string
  readonly ownerNamespace: string
  readonly signal: AbortSignal
  readonly reportProgress: (progress: ExtensionProgress) => void
  readonly readAsset: (assetVersionId: string) => Promise<ExtensionAssetGrant>
  readonly registerOutput: (output: unknown) => Promise<ExtensionOutputReference>
}

export type ExtensionAccessRequirements = {
  readonly workbenches: readonly WorkbenchKind[]
  readonly permissions: readonly string[]
}

export type AuthorizationFailure =
  | {
      readonly reason: 'workbench_not_allowed'
      readonly workbench: WorkbenchKind
      readonly allowed: readonly WorkbenchKind[]
    }
  | { readonly reason: 'role_forbidden'; readonly role: WorkspaceRole }
  | { readonly reason: 'permission_missing'; readonly missingPermissions: readonly string[] }

export function authorizationFailure(
  requirements: ExtensionAccessRequirements,
  caller: ExtensionCaller,
): AuthorizationFailure | undefined {
  if (!requirements.workbenches.includes(caller.workbench)) {
    return {
      reason: 'workbench_not_allowed',
      workbench: caller.workbench,
      allowed: requirements.workbenches,
    }
  }
  if (caller.role === 'viewer') return { reason: 'role_forbidden', role: caller.role }
  const missing = requirements.permissions.filter((permission) => !caller.permissions.includes(permission))
  if (missing.length > 0) return { reason: 'permission_missing', missingPermissions: missing }
  return undefined
}
