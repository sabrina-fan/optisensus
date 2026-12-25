import type { WorkspaceRole } from './access-policy.js'
import type { EditApprovalScope } from './edit-approval/types.js'

export type EditApprovalRoute = {
  workspaceId: string
  workbench: string
  projectId: string
  cookieHeader: string | undefined
}

export type EditApprovalHttpScope = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  projectId: string
  workbench: 'cy'
  role: WorkspaceRole
  canWrite: boolean
}

export function editApprovalScopeOf(scope: EditApprovalHttpScope): EditApprovalScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}
