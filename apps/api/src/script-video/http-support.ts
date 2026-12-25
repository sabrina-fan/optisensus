import type {
  ScriptVideoHttpScope as ScriptVideoHttpScopeType,
  ScriptVideoOwnerScope as ScriptVideoOwnerScopeType,
  ScriptVideoRoute as ScriptVideoRouteType,
} from './types.ts'

export type ScriptVideoRoute = ScriptVideoRouteType
export type ScriptVideoHttpScope = ScriptVideoHttpScopeType
export type ScriptVideoOwnerScope = ScriptVideoOwnerScopeType

export function ownerScopeOf(scope: ScriptVideoHttpScope): ScriptVideoOwnerScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
    ownerUserId: scope.userId,
  }
}

export type ScriptVideoAuditInput = {
  resourceType: string
  resourceId: string
  requestDigest?: string
  resultSummary: Record<string, unknown>
  durationMs: number
}
