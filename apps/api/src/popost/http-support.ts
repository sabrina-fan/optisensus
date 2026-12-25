import type {
  PopostHttpScope as PopostHttpScopeType,
  PopostOwnerScope as PopostOwnerScopeType,
  PopostRoute as PopostRouteType,
} from './types.ts'

export type PopostRoute = PopostRouteType
export type PopostHttpScope = PopostHttpScopeType
export type PopostOwnerScope = PopostOwnerScopeType

export function ownerScopeOf(scope: PopostHttpScope): PopostOwnerScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
    ownerUserId: scope.userId,
  }
}

export type PopostAuditInput = {
  resourceType: string
  resourceId: string
  requestDigest?: string
  resultSummary: Record<string, unknown>
  durationMs: number
}
