import { Inject, Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import {
  accessFail,
  canAssignRole,
  canManageTargetRole,
  canWriteRole,
  isIdentifier,
  isWorkbenchKind,
  parseRoleBody,
  parseWorkbenchBody,
  parseWorkspaceCreateBody,
  WORKBENCH_LABELS,
  type AccessResult,
  type WorkspaceRole,
} from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import type { MembershipRecord, WorkspaceRecord, WorkspaceTransaction } from './access-store.js'
import { AccessDatabaseService } from './access-database.service.js'
import { IdentityService } from './identity.service.js'
import {
  logPlatformAudit,
  platformAuditFailure,
  requestDigestFor,
  type PlatformAuditActor,
} from './platform-audit.js'

async function createWorkspaceForOwner(
  database: AccessDatabaseService,
  ownerId: string,
  name: string,
): Promise<WorkspaceRecord> {
  const store = await database.store()
  const workspaceId = `ws_${randomUUID()}`
  const { workspace } = await store.createWorkspaceWithOwner({
    workspace: { id: workspaceId, name },
    membership: { id: `mem_${randomUUID()}`, workspaceId, userId: ownerId, role: 'owner' },
  })
  return workspace
}

function auditWorkspaceCreateFailure(input: {
  actor: PlatformAuditActor
  action: string
  started: number
  requestDigest: string
  error: unknown
}): void {
  const failure = platformAuditFailure(input.error)
  const actor =
    input.actor.actorId !== undefined
      ? input.actor
      : failure.actorId !== undefined
        ? { actorType: 'session' as const, actorId: failure.actorId }
        : input.actor
  logPlatformAudit({
    actor,
    action: input.action,
    resourceType: 'workspace',
    outcome: failure.outcome,
    code: failure.code,
    ...(failure.reason === undefined ? {} : { reason: failure.reason }),
    requestDigest: input.requestDigest,
    durationMs: Date.now() - input.started,
  })
}

@Injectable()
export class AccessService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AccessDatabaseService) private readonly database: AccessDatabaseService,
  ) {}

  private auditAccess(
    action: string,
    workspaceId: string,
    actorUserId: string,
    extra: Record<string, unknown> = {},
  ): void {
    this.guard.log('access.audit', { outcome: 'ok', action, workspaceId, actorUserId, ...extra })
  }

  private async requireActor(
    store: Pick<WorkspaceTransaction, 'membershipFor' | 'workspaceById'>,
    workspaceId: string,
    userId: string,
    action: string,
  ): Promise<{ workspace: WorkspaceRecord; membership: MembershipRecord }> {
    const fields = { userId, workspaceId }
    if (!isIdentifier(workspaceId)) this.denyWorkspace(action, 'membership_missing', fields)
    const membership = await store.membershipFor(workspaceId, userId)
    if (!membership) this.denyWorkspace(action, 'membership_missing', fields)
    const workspace = await store.workspaceById(workspaceId)
    if (!workspace) this.denyWorkspace(action, 'workspace_missing', fields)
    return { workspace, membership }
  }

  private denyWorkspace(action: string, reason: string, fields: Readonly<Record<string, unknown>>): never {
    return this.guard.deny(action, reason, fields, {
      code: 'WORKSPACE_FORBIDDEN',
      message: '无权访问该工作空间',
    })
  }

  private async ownerCount(
    store: Pick<WorkspaceTransaction, 'membershipsForWorkspace'>,
    workspaceId: string,
  ): Promise<number> {
    const members = await store.membershipsForWorkspace(workspaceId)
    return members.filter((member) => member.role === 'owner').length
  }

  private async managedTarget(input: {
    transactionClient: WorkspaceTransaction
    workspaceId: string
    targetUserId: string
    actorRole: WorkspaceRole
    action: string
    fields: Readonly<Record<string, unknown>>
  }): Promise<MembershipRecord> {
    const target = await input.transactionClient.membershipFor(input.workspaceId, input.targetUserId)
    if (!target) accessFail('MEMBER_NOT_FOUND', '成员不存在', 404, 'member_missing')
    if (canManageTargetRole(input.actorRole, target.role)) return target
    return this.guard.deny(input.action, 'role_forbidden', input.fields, {
      code: 'ROLE_FORBIDDEN',
      message: '当前角色无权执行该操作',
    })
  }

  private async withWorkspaceManager<T>(input: {
    workspaceId: string
    cookieHeader: string | undefined
    action: string
    details?: Readonly<Record<string, unknown>>
    run: (context: {
      transactionClient: WorkspaceTransaction
      membership: MembershipRecord
      fields: Readonly<Record<string, unknown>>
    }) => Promise<T>
  }): Promise<{ actorUserId: string; value: T }> {
    const session = await this.identity.requireWorkbenchSession(input.cookieHeader)
    const store = await this.database.store()
    const fields = {
      userId: session.user.id,
      workspaceId: input.workspaceId,
      ...input.details,
    }
    const outcome = await store.runWorkspaceTransaction(input.workspaceId, async (transactionClient) => {
      const { membership } = await this.requireActor(
        transactionClient,
        input.workspaceId,
        session.user.id,
        input.action,
      )
      this.guard.requireManager(membership, input.action, fields)
      return input.run({ transactionClient, membership, fields })
    })
    if (!outcome.locked) this.denyWorkspace(input.action, 'workspace_missing', fields)
    return { actorUserId: session.user.id, value: outcome.value }
  }

  async createWorkspace(body: unknown, cookieHeader: string | undefined): Promise<AccessResult> {
    const action = 'admin.workspaces.create'
    const started = Date.now()
    const requestDigest = requestDigestFor(body)
    let actor: PlatformAuditActor = { actorType: 'anonymous' }
    try {
      const session = await this.identity.requirePlatformAdminSession(cookieHeader)
      actor = { actorType: 'platform_admin', actorId: session.user.id }
      const input = this.guard.parseBody(parseWorkspaceCreateBody(body), 'create_workspace', {
        actorId: session.user.id,
      })
      const owner = await this.identity.findUserByEmail(input.email)
      if (!owner) accessFail('ACCOUNT_NOT_FOUND', '账号不存在', 404, 'account_missing')
      const workspace = await createWorkspaceForOwner(this.database, owner.id, input.name)
      logPlatformAudit({
        actor,
        action,
        resourceType: 'workspace',
        resourceId: workspace.id,
        targetUserId: owner.id,
        outcome: 'ok',
        role: 'owner',
        requestDigest,
        durationMs: Date.now() - started,
      })
      this.auditAccess('create_workspace', workspace.id, session.user.id, { targetUserId: owner.id })
      return {
        status: 201,
        body: {
          status: 'ok',
          workspace: { id: workspace.id, name: workspace.name },
          membership: { userId: owner.id, role: 'owner' },
        },
      }
    } catch (error) {
      auditWorkspaceCreateFailure({ actor, action, started, requestDigest, error })
      throw error
    }
  }

  async getWorkspace(workspaceId: string, cookieHeader: string | undefined): Promise<AccessResult> {
    const session = await this.identity.requireWorkbenchSession(cookieHeader)
    const store = await this.database.store()
    const { workspace, membership } = await this.requireActor(
      store,
      workspaceId,
      session.user.id,
      'read_workspace',
    )
    const members = await store.membershipsForWorkspace(workspace.id)
    const entitlements = await store.entitlementsForWorkspace(workspace.id)
    return {
      status: 200,
      body: {
        status: 'ok',
        workspace: { id: workspace.id, name: workspace.name },
        role: membership.role,
        members: members.map((member) => ({ userId: member.userId, role: member.role })),
        entitlements: entitlements.map((entitlement) => ({
          workbench: entitlement.workbench,
          label: WORKBENCH_LABELS[entitlement.workbench],
        })),
      },
    }
  }

  async updateMemberRole(
    workspaceId: string,
    userId: string,
    body: unknown,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const action = 'update_member_role'
    const { actorUserId, value } = await this.withWorkspaceManager({
      workspaceId,
      cookieHeader,
      action,
      details: { targetUserId: userId },
      run: async ({ transactionClient, membership, fields }) => {
        const newRole: WorkspaceRole = this.guard.parseBody(parseRoleBody(body), action, fields)
        const target = await this.managedTarget({
          transactionClient,
          workspaceId,
          targetUserId: userId,
          actorRole: membership.role,
          action,
          fields,
        })
        if (!canAssignRole(membership.role, newRole)) {
          return this.guard.deny(action, 'role_forbidden', fields, {
            code: 'ROLE_FORBIDDEN',
            message: '当前角色无权执行该操作',
          })
        }
        if (
          target.role === 'owner' &&
          newRole !== 'owner' &&
          (await this.ownerCount(transactionClient, workspaceId)) <= 1
        ) {
          accessFail('LAST_OWNER', '工作空间至少保留一名所有者', 409, 'last_owner')
        }
        const updated = await transactionClient.updateMembershipRole(workspaceId, userId, newRole)
        if (!updated) accessFail('MEMBER_NOT_FOUND', '成员不存在', 404, 'member_missing')
        return { updated, newRole }
      },
    })
    this.auditAccess(action, workspaceId, actorUserId, { targetUserId: userId, role: value.newRole })
    return {
      status: 200,
      body: { status: 'ok', membership: { workspaceId, userId, role: value.updated.role } },
    }
  }

  async removeMember(
    workspaceId: string,
    userId: string,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const action = 'remove_member'
    const { actorUserId } = await this.withWorkspaceManager({
      workspaceId,
      cookieHeader,
      action,
      details: { targetUserId: userId },
      run: async ({ transactionClient, membership, fields }) => {
        const target = await this.managedTarget({
          transactionClient,
          workspaceId,
          targetUserId: userId,
          actorRole: membership.role,
          action,
          fields,
        })
        if (target.role === 'owner' && (await this.ownerCount(transactionClient, workspaceId)) <= 1) {
          accessFail('LAST_OWNER', '工作空间至少保留一名所有者', 409, 'last_owner')
        }
        await transactionClient.deleteMembership(workspaceId, userId)
      },
    })
    this.auditAccess(action, workspaceId, actorUserId, { targetUserId: userId })
    return { status: 200, body: { status: 'ok' } }
  }

  async grantEntitlement(
    workspaceId: string,
    body: unknown,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const action = 'grant_entitlement'
    const { actorUserId, value: entitlement } = await this.withWorkspaceManager({
      workspaceId,
      cookieHeader,
      action,
      run: async ({ transactionClient, fields }) => {
        const workbench = this.guard.parseBody(parseWorkbenchBody(body), action, fields)
        if (await transactionClient.entitlementFor(workspaceId, workbench)) {
          accessFail('ENTITLEMENT_EXISTS', '该工作台已开通', 409, 'entitlement_exists')
        }
        return transactionClient.createEntitlement({
          id: `ent_${randomUUID()}`,
          workspaceId,
          ownerNamespace: `ns_${randomUUID().replaceAll('-', '')}`,
          workbench,
        })
      },
    })
    this.auditAccess(action, workspaceId, actorUserId, { workbench: entitlement.workbench })
    return {
      status: 201,
      body: {
        status: 'ok',
        entitlement: {
          workbench: entitlement.workbench,
          label: WORKBENCH_LABELS[entitlement.workbench],
          ownerNamespace: entitlement.ownerNamespace,
        },
      },
    }
  }

  async revokeEntitlement(
    workspaceId: string,
    workbench: string,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const action = 'revoke_entitlement'
    const { actorUserId } = await this.withWorkspaceManager({
      workspaceId,
      cookieHeader,
      action,
      details: { workbench },
      run: async ({ transactionClient }) => {
        if (!isWorkbenchKind(workbench)) {
          accessFail('ENTITLEMENT_NOT_FOUND', '工作台开通不存在', 404, 'entitlement_missing')
        }
        const deleted = await transactionClient.deleteEntitlement(workspaceId, workbench)
        if (!deleted) accessFail('ENTITLEMENT_NOT_FOUND', '工作台开通不存在', 404, 'entitlement_missing')
      },
    })
    this.auditAccess(action, workspaceId, actorUserId, { workbench })
    return { status: 200, body: { status: 'ok' } }
  }

  async listWorkbenches(cookieHeader: string | undefined): Promise<AccessResult> {
    const session = await this.identity.requireWorkbenchSession(cookieHeader)
    const store = await this.database.store()
    const memberships = await store.workspacesForUser(session.user.id)
    const workspaces = []
    for (const membership of memberships) {
      const entitlements = await store.entitlementsForWorkspace(membership.id)
      const workbenches = []
      for (const entitlement of entitlements) {
        const canWrite = canWriteRole(membership.role)
        const projects = await store.projectsFor(
          membership.id,
          entitlement.workbench,
          entitlement.ownerNamespace,
        )
        workbenches.push({
          workbench: entitlement.workbench,
          label: WORKBENCH_LABELS[entitlement.workbench],
          canWrite,
          projects: projects.map((project) => ({ ...project, canWrite })),
        })
      }
      workspaces.push({
        id: membership.id,
        name: membership.name,
        role: membership.role,
        workbenches,
      })
    }
    return { status: 200, body: { status: 'ok', workspaces } }
  }
}
