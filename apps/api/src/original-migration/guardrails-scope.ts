import { canWriteRole, isWorkbenchRole } from '../access-policy.ts'
import { forOpening } from '../access-records.ts'
import type { AccessStore } from '../access-store.ts'
import { safeError } from './guardrails-common.ts'
import type { MigrationScope } from './types.ts'

const REQUIRED_WORKBENCHES = ['ic', 'cy', 'jm'] as const
type AccessScopeStore = Pick<AccessStore, 'workspaceById' | 'membershipFor' | 'entitlementsForWorkspace'>
type Membership = NonNullable<Awaited<ReturnType<AccessScopeStore['membershipFor']>>>
type Entitlements = Awaited<ReturnType<AccessScopeStore['entitlementsForWorkspace']>>

function resolveNamespaces(
  entitlements: Entitlements,
  membership: Membership,
  scope: MigrationScope,
): Partial<Record<'ic' | 'cy' | 'jm', string>> {
  const resolved: Partial<Record<'ic' | 'cy' | 'jm', string>> = {}
  for (const workbench of REQUIRED_WORKBENCHES) {
    const entitlement = entitlements.find(
      (item) => item.workbench === workbench && item.workspaceId === scope.workspaceId,
    )
    if (entitlement === undefined) safeError('MIGRATION_SCOPE_ENTITLEMENT_MISSING')
    const role = forOpening(membership, entitlement)?.role
    if (!isWorkbenchRole(role) || !canWriteRole(role)) safeError('MIGRATION_SCOPE_GRANT_INVALID')
    const requested = scope.ownerNamespaces?.[workbench]
    if (requested !== undefined && requested !== entitlement.ownerNamespace)
      safeError('MIGRATION_SCOPE_NAMESPACE_MISMATCH')
    resolved[workbench] = entitlement.ownerNamespace
  }
  return resolved
}

export async function validateMigrationAccessScope(input: {
  access: AccessScopeStore
  scope: MigrationScope
}): Promise<MigrationScope> {
  const { access, scope } = input
  const workspace = await access.workspaceById(scope.workspaceId).catch(() => null)
  if (workspace?.id !== scope.workspaceId) safeError('MIGRATION_SCOPE_WORKSPACE_INVALID')
  const membership = await access.membershipFor(scope.workspaceId, scope.userId).catch(() => null)
  if (membership?.userId !== scope.userId || membership.workspaceId !== scope.workspaceId)
    safeError('MIGRATION_SCOPE_USER_INVALID')
  const entitlements = await access.entitlementsForWorkspace(scope.workspaceId).catch(() => [])
  const resolved = resolveNamespaces(entitlements, membership, scope)
  if (!Object.values(resolved).includes(scope.ownerNamespace)) safeError('MIGRATION_SCOPE_NAMESPACE_INVALID')
  return { ...scope, ownerNamespaces: resolved }
}
