import type { WorkspaceRole } from './access-policy.js'
import type { AnimationScope } from './animation/types.js'

export type AnimationRoute = {
  workspaceId: string
  workbench: string
  projectId: string
  cookieHeader: string | undefined
}

export type AnimationHttpScope = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  projectId: string
  workbench: 'cy'
  role: WorkspaceRole
  canWrite: boolean
}

export function animationScopeOf(scope: AnimationHttpScope): AnimationScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}
