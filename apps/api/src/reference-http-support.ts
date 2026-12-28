import type { WorkbenchRole } from './access-policy.js'
import type { ReferenceScope } from './reference-proposals/types.js'

export type ReferenceRoute = {
  workspaceId: string
  workbench: string
  projectId: string
  cookieHeader: string | undefined
}

export type ReferenceHttpScope = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  projectId: string
  workbench: 'cy'
  role: WorkbenchRole
  canWrite: boolean
}

export function referenceScopeOf(scope: ReferenceHttpScope): ReferenceScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

export function referenceActorOf(scope: ReferenceHttpScope): ReferenceScope & { userId: string } {
  return { ...referenceScopeOf(scope), userId: scope.userId }
}
