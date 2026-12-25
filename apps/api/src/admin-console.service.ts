import { Inject, Injectable } from '@nestjs/common'
import {
  isIdentifier,
  parseWorkspaceSettingsBody,
  WORKBENCH_LABELS,
  type AccessResult,
  type WorkspaceRole,
} from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { AccessDatabaseService } from './access-database.service.js'
import type {
  AccessStore,
  EntitlementRecord,
  MembershipRecord,
  WorkspaceRecord,
  WorkspaceTransaction,
} from './access-store.js'
import { IdentityService } from './identity.service.js'
import { requestDigestOf } from './observability-digest.js'
import { ObservabilityRecorder } from './observability-recorder.js'

type ManagerContext = {
  userId: string
  workspace: WorkspaceRecord
  membership: MembershipRecord
  store: AccessStore
}

type SettingsOutcome = {
  workspace: WorkspaceRecord
  role: WorkspaceRole
  entitlements: EntitlementRecord[]
}

type AuditInput = {
  userId: string
  workspaceId: string
  name: string
  body: unknown
  entitlements: readonly EntitlementRecord[]
  durationMs: number
}

function workspaceView(workspace: WorkspaceRecord): { id: string; name: string } {
  return { id: workspace.id, name: workspace.name }
}

function workbenchViews(entitlements: readonly EntitlementRecord[]) {
  return entitlements.map((entitlement) => ({
    workbench: entitlement.workbench,
    label: WORKBENCH_LABELS[entitlement.workbench],
  }))
}

@Injectable()
export class AdminConsoleService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AccessDatabaseService) private readonly database: AccessDatabaseService,
    @Inject(ObservabilityRecorder) private readonly observability: ObservabilityRecorder,
  ) {}

  private denyWorkspace(action: string, reason: string, fields: Readonly<Record<string, unknown>>): never {
    return this.guard.deny(action, reason, fields, {
      code: 'WORKSPACE_FORBIDDEN',
      message: '无权访问该工作空间',
    })
  }

  private async requireManager(
    workspaceId: string,
    cookieHeader: string | undefined,
    action: string,
  ): Promise<ManagerContext> {
    const session = await this.identity.requireWorkbenchSession(cookieHeader)
    const store = await this.database.store()
    const fields = { userId: session.user.id, workspaceId }
    if (!isIdentifier(workspaceId)) this.denyWorkspace(action, 'workspace_missing', fields)
    const membership = await store.membershipFor(workspaceId, session.user.id)
    if (!membership) this.denyWorkspace(action, 'membership_missing', fields)
    const workspace = await store.workspaceById(workspaceId)
    if (!workspace) this.denyWorkspace(action, 'workspace_missing', fields)
    this.guard.requireManager(membership, action, fields)
    return { userId: session.user.id, workspace, membership, store }
  }

  async listUsers(workspaceId: string, cookieHeader: string | undefined): Promise<AccessResult> {
    const action = 'admin.users.list'
    const context = await this.requireManager(workspaceId, cookieHeader, action)
    const memberships = await context.store.membershipsForWorkspace(workspaceId)
    const users = await this.identity.findUsersByIds(memberships.map((member) => member.userId))
    const byId = new Map(users.map((user) => [user.id, user]))
    const rows = memberships.flatMap((member) => {
      const user = byId.get(member.userId)
      if (!user) return []
      return [
        {
          userId: user.id,
          name: user.name,
          email: user.email,
          role: member.role,
          mustChangePassword: user.mustChangePassword,
        },
      ]
    })
    this.guard.log('admin.audit', {
      outcome: 'ok',
      action,
      userId: context.userId,
      workspaceId,
      count: rows.length,
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        workspace: workspaceView(context.workspace),
        role: context.membership.role,
        users: rows,
      },
    }
  }

  async getSettings(workspaceId: string, cookieHeader: string | undefined): Promise<AccessResult> {
    const action = 'admin.settings.read'
    const context = await this.requireManager(workspaceId, cookieHeader, action)
    const entitlements = await context.store.entitlementsForWorkspace(workspaceId)
    this.guard.log('admin.audit', {
      outcome: 'ok',
      action,
      userId: context.userId,
      workspaceId,
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        workspace: workspaceView(context.workspace),
        role: context.membership.role,
        workbenches: workbenchViews(entitlements),
      },
    }
  }

  private async applySettingsUpdate(input: {
    transactionClient: WorkspaceTransaction
    workspaceId: string
    userId: string
    body: unknown
    action: string
    fields: Readonly<Record<string, unknown>>
  }): Promise<SettingsOutcome> {
    const { transactionClient, workspaceId, userId, action, fields } = input
    const membership = isIdentifier(workspaceId)
      ? await transactionClient.membershipFor(workspaceId, userId)
      : null
    if (!membership) this.denyWorkspace(action, 'membership_missing', fields)
    const workspace = await transactionClient.workspaceById(workspaceId)
    if (!workspace) this.denyWorkspace(action, 'workspace_missing', fields)
    this.guard.requireManager(membership, action, fields)
    const name = this.guard.parseBody(parseWorkspaceSettingsBody(input.body), action, fields)
    const updated = await transactionClient.updateWorkspaceName(workspaceId, name)
    if (!updated) this.denyWorkspace(action, 'workspace_missing', fields)
    const entitlements = await transactionClient.entitlementsForWorkspace(workspaceId)
    return { workspace: updated, role: membership.role, entitlements }
  }

  private async recordSettingsAudit(input: AuditInput): Promise<void> {
    const requestDigest = requestDigestOf(input.body)
    for (const entitlement of input.entitlements) {
      await this.observability.record({
        scope: {
          workspaceId: input.workspaceId,
          ownerNamespace: entitlement.ownerNamespace,
          workbench: entitlement.workbench,
        },
        category: 'audit',
        action: 'admin.settings.update',
        outcome: 'ok',
        actorId: input.userId,
        resourceType: 'workspace',
        resourceId: input.workspaceId,
        requestDigest,
        resultSummary: { name: input.name },
        durationMs: input.durationMs,
      })
    }
  }

  async updateSettings(
    workspaceId: string,
    body: unknown,
    cookieHeader: string | undefined,
  ): Promise<AccessResult> {
    const action = 'admin.settings.update'
    const session = await this.identity.requireWorkbenchSession(cookieHeader)
    const store = await this.database.store()
    const userId = session.user.id
    const fields = { userId, workspaceId }
    const started = Date.now()
    const outcome = await store.runWorkspaceTransaction(workspaceId, (transactionClient) =>
      this.applySettingsUpdate({
        transactionClient,
        workspaceId,
        userId,
        body,
        action,
        fields,
      }),
    )
    if (!outcome.locked) this.denyWorkspace(action, 'workspace_missing', fields)
    const { workspace, role, entitlements } = outcome.value
    const durationMs = Date.now() - started
    this.guard.log('access.audit', {
      outcome: 'ok',
      action: 'update_workspace_settings',
      workspaceId,
      actorUserId: userId,
      name: workspace.name,
    })
    this.guard.log('admin.audit', {
      outcome: 'ok',
      action,
      userId,
      workspaceId,
      name: workspace.name,
      durationMs,
    })
    await this.recordSettingsAudit({
      userId,
      workspaceId,
      name: workspace.name,
      body,
      entitlements,
      durationMs,
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        workspace: workspaceView(workspace),
        role,
        workbenches: workbenchViews(entitlements),
      },
    }
  }
}
