import { forOpening, type MembershipRecord } from '../access-records.ts'
import type { ExtensionCaller } from '@optisensus/extensions'
import {
  canWriteRole,
  isIdentifier,
  isWorkbenchKind,
  type WorkbenchRole,
  type WorkbenchKind,
} from '../access-policy.ts'
import { extensionPermissionsForRole } from './permissions.ts'

type ExtensionGuardFailure = {
  readonly code: string
  readonly message: string
  readonly status?: number
}

export type ExtensionGuardPort = {
  deny(
    action: string,
    reason: string,
    fields: Readonly<Record<string, unknown>>,
    failure: ExtensionGuardFailure,
  ): never
  log(event: string, fields: Readonly<Record<string, unknown>>): void
}

type ExtensionMembership = {
  readonly id: string
  readonly workspaceId: string
  readonly userId: string
  readonly role: WorkbenchRole
}

type ExtensionWorkspace = {
  readonly id: string
  readonly name: string
}

type ExtensionEntitlement = {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: WorkbenchKind
}

export type ExtensionScopeStore = {
  membershipFor(workspaceId: string, userId: string): Promise<MembershipRecord | null>
  workspaceById(workspaceId: string): Promise<ExtensionWorkspace | null>
  entitlementFor(workspaceId: string, workbench: string): Promise<ExtensionEntitlement | null>
}

export type ExtensionIdentityPort = {
  requireWorkbenchSession(cookieHeader: string | undefined): Promise<{ user: { id: string } }>
}

export type ExtensionDatabasePort = {
  store(): Promise<ExtensionScopeStore>
}

export type ExtensionScopePorts = {
  readonly identity: ExtensionIdentityPort
  readonly database: ExtensionDatabasePort
  readonly guard: ExtensionGuardPort
}

export type ExtensionScope = {
  readonly userId: string
  readonly membership: ExtensionMembership
  readonly workspace: ExtensionWorkspace
  readonly entitlement: ExtensionEntitlement
  readonly caller: ExtensionCaller
}

type ExtensionScopeRequest = {
  readonly workspaceId: string
  readonly workbench: string
  readonly cookieHeader: string | undefined
  readonly action: string
}

function denyWorkbench(
  guard: ExtensionGuardPort,
  action: string,
  reason: string,
  fields: Readonly<Record<string, unknown>>,
): never {
  return guard.deny(action, reason, fields, {
    code: 'WORKBENCH_FORBIDDEN',
    message: '无权访问该工作台',
    status: 403,
  })
}

function callerOf(membership: ExtensionMembership, entitlement: ExtensionEntitlement): ExtensionCaller {
  return Object.freeze({
    ownerNamespace: entitlement.ownerNamespace,
    workbench: entitlement.workbench,
    role: membership.role,
    permissions: extensionPermissionsForRole(membership.role),
  })
}

export async function resolveExtensionScope(
  ports: ExtensionScopePorts,
  request: ExtensionScopeRequest,
): Promise<ExtensionScope> {
  const { workspaceId, workbench, cookieHeader, action } = request
  const session = await ports.identity.requireWorkbenchSession(cookieHeader)
  const store = await ports.database.store()
  const userId = session.user.id
  const fields = { userId, workspaceId, workbench }
  if (!isWorkbenchKind(workbench)) denyWorkbench(ports.guard, action, 'invalid_workbench', fields)
  const workspace = await store.workspaceById(workspaceId)
  if (!workspace) denyWorkbench(ports.guard, action, 'workspace_missing', fields)
  const entitlement = await store.entitlementFor(workspaceId, workbench)
  if (!entitlement) denyWorkbench(ports.guard, action, 'entitlement_missing', fields)
  const raw = isIdentifier(workspaceId) ? await store.membershipFor(workspaceId, userId) : null
  const membership = forOpening(raw, entitlement)
  if (!membership) denyWorkbench(ports.guard, action, 'membership_missing', fields)
  return {
    userId,
    membership,
    workspace,
    entitlement,
    caller: callerOf(membership, entitlement),
  }
}

export function requireWriter(guard: ExtensionGuardPort, scope: ExtensionScope, action: string): void {
  if (canWriteRole(scope.membership.role)) return
  guard.deny(
    action,
    'role_forbidden',
    {
      userId: scope.userId,
      workspaceId: scope.workspace.id,
      workbench: scope.entitlement.workbench,
    },
    { code: 'ROLE_FORBIDDEN', message: '当前角色无权执行该操作', status: 403 },
  )
}
