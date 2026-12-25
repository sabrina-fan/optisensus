import type { WorkspaceRole } from './access-policy.js'
import type { ScriptPairingScope } from './script-pairing/types.js'

export type ScriptPairingRoute = {
  workspaceId: string
  workbench: string
  projectId: string
  cookieHeader: string | undefined
}

export type ScriptPairingHttpScope = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  projectId: string
  workbench: 'cy'
  role: WorkspaceRole
  canWrite: boolean
}

export function scriptPairingScopeOf(scope: ScriptPairingHttpScope): ScriptPairingScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}
