import { Inject, Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import {
  accessFail,
  canAssignRole,
  isIdentifier,
  normalizeEmail,
  parseInvitationBody,
  type AccessResult,
} from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import type { WorkspaceTransaction } from './access-store.js'
import { AccessDatabaseService } from './access-database.service.js'
import { IdentityService } from './identity.service.js'

@Injectable()
export class InvitationService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AccessDatabaseService) private readonly database: AccessDatabaseService,
  ) {}

  private async createInvitationInWorkspace(
    transactionClient: WorkspaceTransaction,
    input: {
      workspaceId: string
      actorUserId: string
      body: unknown
      fields: Readonly<Record<string, unknown>>
    },
  ) {
    const { workspaceId, actorUserId, body, fields } = input
    const membership = await transactionClient.membershipFor(workspaceId, actorUserId)
    if (!membership) {
      return this.guard.deny('invite_member', 'membership_missing', fields, {
        code: 'WORKSPACE_FORBIDDEN',
        message: '无权访问该工作空间',
      })
    }
    this.guard.requireManager(membership, 'invite_member', fields)
    const invitation = this.guard.parseBody(parseInvitationBody(body), 'invite_member', fields)
    if (!canAssignRole(membership.role, invitation.role)) {
      return this.guard.deny('invite_member', 'role_forbidden', fields, {
        code: 'ROLE_FORBIDDEN',
        message: '当前角色无权执行该操作',
      })
    }
    const target = await this.identity.findUserByEmail(invitation.email)
    if (!target) accessFail('ACCOUNT_NOT_FOUND', '账号不存在', 404, 'account_missing')
    if (await transactionClient.membershipFor(workspaceId, target.id)) {
      accessFail('ALREADY_MEMBER', '该账号已是空间成员', 409, 'already_member')
    }
    if (await transactionClient.pendingInvitation(workspaceId, invitation.email)) {
      accessFail('INVITATION_EXISTS', '该账号已有待处理邀请', 409, 'invitation_exists')
    }
    return transactionClient.createInvitation({
      id: `inv_${randomUUID()}`,
      workspaceId,
      email: invitation.email,
      role: invitation.role,
      invitedByUserId: actorUserId,
    })
  }

  async invite(workspaceId: string, body: unknown, cookieHeader: string | undefined): Promise<AccessResult> {
    const session = await this.identity.requireWorkbenchSession(cookieHeader)
    const store = await this.database.store()
    const fields = { userId: session.user.id, workspaceId }
    if (!isIdentifier(workspaceId)) {
      return this.guard.deny('invite_member', 'membership_missing', fields, {
        code: 'WORKSPACE_FORBIDDEN',
        message: '无权访问该工作空间',
      })
    }
    const outcome = await store.runWorkspaceTransaction(workspaceId, (transactionClient) =>
      this.createInvitationInWorkspace(transactionClient, {
        workspaceId,
        actorUserId: session.user.id,
        body,
        fields,
      }),
    )
    if (!outcome.locked) {
      return this.guard.deny('invite_member', 'membership_missing', fields, {
        code: 'WORKSPACE_FORBIDDEN',
        message: '无权访问该工作空间',
      })
    }
    const invitation = outcome.value
    this.guard.log('access.audit', {
      outcome: 'ok',
      action: 'invite_member',
      workspaceId,
      actorUserId: session.user.id,
      invitationId: invitation.id,
    })
    return {
      status: 201,
      body: {
        status: 'ok',
        invitation: {
          id: invitation.id,
          workspaceId: invitation.workspaceId,
          email: invitation.email,
          role: invitation.role,
          status: invitation.status,
        },
      },
    }
  }

  async listInvitations(cookieHeader: string | undefined): Promise<AccessResult> {
    const session = await this.identity.requireWorkbenchSession(cookieHeader)
    const store = await this.database.store()
    const invitations = await store.pendingInvitationsForEmail(normalizeEmail(session.user.email))
    const views = []
    for (const invitation of invitations) {
      const workspace = await store.workspaceById(invitation.workspaceId)
      views.push({
        id: invitation.id,
        workspaceId: invitation.workspaceId,
        workspaceName: workspace?.name ?? '',
        role: invitation.role,
        status: invitation.status,
      })
    }
    return { status: 200, body: { status: 'ok', invitations: views } }
  }

  async acceptInvitation(invitationId: string, cookieHeader: string | undefined): Promise<AccessResult> {
    const session = await this.identity.requireWorkbenchSession(cookieHeader)
    const store = await this.database.store()
    const fields = { userId: session.user.id, invitationId }
    const outcome = await store.acceptPendingInvitation({
      invitationId,
      userId: session.user.id,
      normalizedEmail: normalizeEmail(session.user.email),
      membershipId: `mem_${randomUUID()}`,
    })
    if (outcome.kind === 'unavailable' || outcome.kind === 'workspace_missing') {
      return this.guard.deny('accept_invitation', 'invitation_unavailable', fields, {
        code: 'INVITATION_NOT_FOUND',
        message: '邀请不存在或已失效',
        status: 404,
      })
    }
    if (outcome.kind === 'already_member') {
      accessFail('ALREADY_MEMBER', '该账号已是空间成员', 409, 'already_member')
    }
    const { membership } = outcome
    this.guard.log('access.audit', {
      outcome: 'ok',
      action: 'accept_invitation',
      workspaceId: membership.workspaceId,
      actorUserId: session.user.id,
      invitationId,
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        membership: { workspaceId: membership.workspaceId, role: membership.role },
      },
    }
  }
}
