import { sample } from '../sample.mts'
import { canAssignRole, type WorkspaceRole } from '../../../apps/api/src/access-policy.ts'
sample((actor: WorkspaceRole) =>
  (['owner', 'admin', 'member', 'viewer'] as const).map((target) => canAssignRole(actor, target)),
)
