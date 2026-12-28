import { request, rows } from './access.ts'
import type { Scope } from './workflow-budget.ts'

export async function managesBudget(scope: Scope) {
  const r = await request('/v1/workbench/workbenches')
  if (!r?.ok || !r.data) return false
  const space = rows(r.data.workspaces).find((w) => w.id === scope.space)
  if (space?.scopedRoles !== true) return false
  return rows(space.workbenches).some(
    (w) =>
      w.workbench === scope.workbench &&
      w.entitlementId === scope.entitlementId &&
      w.role === 'admin' &&
      w.canManageMembers === true,
  )
}
