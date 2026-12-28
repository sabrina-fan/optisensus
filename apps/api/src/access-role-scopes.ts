import { forOpening, type MembershipRecord, type EntitlementRecord } from './access-records.js'
import { canWriteRole, WORKBENCH_LABELS } from './access-policy.js'
import type { AccessStore } from './access-store.js'
import type { IdentityService } from './identity.service.js'
import { AccessGuard } from './access-guard.js'

const workflowDefinitions = new Set([
  'create_workflow',
  'update_workflow',
  'list_workflows',
  'get_workflow',
  'list_workflow_samples',
])
const sharedWrites = new Set([
  'create_workflow',
  'update_workflow',
  'create_template',
  'update_template',
  'copy_template',
  'retire_template',
  'gallery_create_entry',
  'gallery_create_template',
  'gallery_update_template',
  'gallery_retire_template',
  'bind_image_workflow',
])

type Request = {
  action: string
  userId: string
  workspaceId: string
  cookieHeader: string | undefined
  platform: boolean
  scoped: boolean
}

export async function scopeMember(
  identity: IdentityService,
  raw: MembershipRecord | null,
  opening: EntitlementRecord,
  request: Request,
): Promise<MembershipRecord | null> {
  const { action, workspaceId, userId, platform, cookieHeader, scoped } = request
  const member = forOpening(raw, opening)
  if (!scoped && !raw?.grants) return member
  if (platform && workflowDefinitions.has(action)) {
    await identity.requirePlatformAdminSession(cookieHeader)
    return { id: 'platform', workspaceId, userId, role: 'admin' }
  }
  if (!member?.grants) return null
  if (sharedWrites.has(action))
    new AccessGuard().requireManager(member, action, { userId, workspaceId, workbench: opening.workbench })
  return member
}

export async function listAuthorizedWorkbenches(store: AccessStore, userId: string) {
  const memberships = await store.workspacesForUser(userId)
  const workspaces = []
  for (const summary of memberships) {
    const entitlements = await store.entitlementsForWorkspace(summary.id)
    const membership = await store.membershipFor(summary.id, userId)
    if (!membership) continue
    const workbenches = await listOpenings(store, membership, entitlements)
    if (membership.grants && !workbenches.length) continue
    workspaces.push({
      id: summary.id,
      name: summary.name,
      role: membership.grants ? null : membership.role,
      ...(membership.grants ? { scopedRoles: true } : {}),
      workbenches,
    })
  }
  return { status: 200, body: { status: 'ok', workspaces } }
}

async function listOpenings(
  store: AccessStore,
  membership: MembershipRecord,
  entitlements: EntitlementRecord[],
) {
  const workbenches = []
  for (const entitlement of entitlements) {
    const role = forOpening(membership, entitlement)?.role
    if (!role) continue
    const canWrite = canWriteRole(role)
    const projects = await store.projectsFor(
      membership.workspaceId,
      entitlement.workbench,
      entitlement.ownerNamespace,
    )
    workbenches.push({
      workbench: entitlement.workbench,
      label: WORKBENCH_LABELS[entitlement.workbench],
      ...capabilities(membership, entitlement, role),
      canWrite,
      projects: projects.map((project) => ({ ...project, canWrite })),
    })
  }
  return workbenches
}

export function capabilities(member: MembershipRecord, opening: EntitlementRecord, role = member.role) {
  if (!member.grants) return {}
  return {
    role,
    entitlementId: opening.id,
    canConfigure: role === 'admin',
    canManageMembers: role === 'admin',
  }
}
