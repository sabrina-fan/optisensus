import { createHash, randomUUID } from 'node:crypto'
import {
  accessFail,
  isWorkbenchKind,
  isIdentifier,
  isWorkspaceRole,
  type WorkbenchKind,
} from './access-policy.js'
import { forOpening, type ScopedRole, type WorkspaceRecord } from './access-records.js'
import type { WorkspaceTransaction as Tx } from './access-store.js'
import type { IdentityService } from './identity.service.js'

export function invalid(): never {
  return accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_input')
}
function forbidden(): never {
  return accessFail('ROLE_FORBIDDEN', '当前角色无权执行该操作', 403, 'role_forbidden')
}
function changed(): never {
  return accessFail('ROLE_STATE_CHANGED', '授权状态已变更，请刷新', 409, 'role_state_changed')
}

export function fields(body: unknown, keys: string[]) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(body, k))
  )
    invalid()
  return body as Record<string, unknown>
}

async function accountNames(identity: IdentityService, members: readonly { userId: string }[]) {
  const accounts = await identity.findUsersByIds(members.map((m) => m.userId))
  return new Map(accounts.map((account) => [account.id, account.name]))
}

export async function preview(
  tx: Tx,
  workspace: WorkspaceRecord,
  identity: IdentityService,
  actorId: string,
) {
  const id = workspace.id
  const members = (await tx.membershipsForWorkspace(id)).sort((a, b) => a.id.localeCompare(b.id))
  const accounts = await accountNames(identity, members)
  const openings = await tx.entitlementsForWorkspace(id)
  const pendingIds = await tx.pendingIds(id)
  const rows = members.flatMap((m) =>
    openings.map((e) => ({
      userId: m.userId,
      name: accounts.get(m.userId) ?? null,
      workbench: e.workbench,
      entitlementId: e.id,
      before: m.role,
      role: accounts.has(m.userId) ? (m.role === 'owner' ? 'admin' : m.role) : null,
    })),
  )
  const excluded = members.filter((m) => !accounts.has(m.userId)).map((m) => m.userId)
  const revision = createHash('sha256')
    .update(JSON.stringify({ actorId, workspace, members, openings, pendingIds, excluded }))
    .digest('hex')
  return { workspace, members, openings, rows, excluded, pendingIds, revision }
}

export async function activate(
  tx: Tx,
  workspace: WorkspaceRecord,
  identity: IdentityService,
  actorId: string,
  body: unknown,
) {
  const { revision } = fields(body, ['revision'])
  if (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)) invalid()
  if (workspace.scopedRoles) return { changed: false }
  const plan = await preview(tx, workspace, identity, actorId)
  if (plan.revision !== revision) changed()
  await tx.activateRoles(workspace.id)
  const byUser = new Map<string, Record<string, ScopedRole>>()
  for (const row of plan.rows) {
    if (!row.role) continue
    const grants = byUser.get(row.userId) ?? {}
    grants[row.entitlementId] = row.role
    byUser.set(row.userId, grants)
  }
  for (const member of plan.members) {
    await tx.setGrants(workspace.id, member.userId, byUser.get(member.userId) ?? {})
  }
  return { changed: true, rows: plan.rows, revokedInvitations: plan.pendingIds.length }
}

export async function openings(
  tx: Tx,
  workspace: WorkspaceRecord,
  actorId: string,
  platform: boolean,
  identity: IdentityService,
) {
  if (!workspace.scopedRoles) changed()
  const es = await tx.entitlementsForWorkspace(workspace.id)
  const members = await tx.membershipsForWorkspace(workspace.id)
  const actor = members.find((m) => m.userId === actorId)
  const visible = es.filter((e) => platform || forOpening(actor ?? null, e)?.role === 'admin')
  if (!platform && !visible.length) forbidden()
  const accounts = await accountNames(
    identity,
    members.filter((m) => visible.some((e) => forOpening(m, e))),
  )
  return {
    workspace,
    platformAdmin: platform,
    workbenches: visible.map((e) => ({
      workbench: e.workbench,
      entitlementId: e.id,
      members: members.flatMap((m) => {
        const role = forOpening(m, e)?.role
        return role ? [{ userId: m.userId, name: accounts.get(m.userId) ?? null, role }] : []
      }),
    })),
  }
}

export async function toggle(tx: Tx, id: string, body: unknown) {
  const { workbench, entitlementId } = fields(body, ['workbench', 'entitlementId'])
  if (!isWorkbenchKind(workbench)) invalid()
  const current = await tx.entitlementFor(id, workbench)
  if (entitlementId === null) {
    if (current) changed()
    const e = await tx.createEntitlement({
      id: 'ent_' + randomUUID(),
      workspaceId: id,
      ownerNamespace: 'ns_' + randomUUID().replaceAll('-', ''),
      workbench,
    })
    return { workbench, before: null, entitlementId: e.id }
  }
  if (!current || current.id !== entitlementId) changed()
  await tx.deleteEntitlement(id, workbench)
  return { workbench, before: current.id, entitlementId: null }
}

type Assignment = { workbench: WorkbenchKind; entitlementId: string; userId: string; role: ScopedRole | null }

export function assignment(body: unknown): Assignment {
  const { workbench, entitlementId, userId, role } = fields(body, [
    'workbench',
    'entitlementId',
    'userId',
    'role',
  ])
  if (
    !isWorkbenchKind(workbench) ||
    !isIdentifier(userId) ||
    !isIdentifier(entitlementId) ||
    !(role === null || (isWorkspaceRole(role) && role !== 'owner'))
  )
    invalid()
  return { workbench, entitlementId, userId, role }
}

function authorizeChange(
  actor: ScopedRole | 'owner' | undefined,
  before: string | null,
  role: ScopedRole | null,
) {
  if (actor !== 'admin' || !before || before === 'admin' || role === 'admin') forbidden()
}

async function ensureAccount(identity: IdentityService, userId: string) {
  if (!(await identity.findUsersByIds([userId])).some((u) => u.id === userId))
    accessFail('ACCOUNT_NOT_FOUND', '账号不存在', 404, 'account_missing')
}

export async function assign(
  tx: Tx,
  id: string,
  input: Assignment,
  { actorId, platform }: { actorId: string; platform: boolean },
  identity: IdentityService,
) {
  const { workbench, entitlementId, userId, role } = input
  const e = await tx.entitlementFor(id, workbench)
  if (!e || e.id !== entitlementId) changed()
  const target = await tx.membershipFor(id, userId)
  const before = forOpening(target, e)?.role ?? null
  if (!platform) {
    const actor = forOpening(await tx.membershipFor(id, actorId), e)
    authorizeChange(actor?.role, before, role)
  }
  if (role !== null) await ensureAccount(identity, userId)
  await saveAssignment(tx, id, input, target)
  return { workbench, entitlementId, targetUserId: userId, before, role }
}

async function saveAssignment(
  tx: Tx,
  id: string,
  { userId, role, entitlementId }: Assignment,
  target: import('./access-records.js').MembershipRecord | null,
) {
  const grants = { ...target?.grants }
  if (role === null) delete grants[entitlementId]
  else grants[entitlementId] = role
  if (target) await tx.setGrants(id, userId, grants)
  else if (role)
    await tx.createMembership({ id: 'mem_' + randomUUID(), workspaceId: id, userId, role: 'viewer', grants })
}
