import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import type { WorkspaceRole } from './access-policy.js'
import { invitationView, type AcceptInvitationResult, type InvitationRecord } from './access-records.js'
import { createMembership, membershipFor } from './access-workspace-store.js'

export type CreateInvitationInput = {
  id: string
  workspaceId: string
  email: string
  role: WorkspaceRole
  invitedByUserId: string
}

export async function createInvitation(
  businessClient: BusinessModels,
  input: CreateInvitationInput,
): Promise<InvitationRecord> {
  const row = await businessClient.invitation.create({
    data: {
      ...input,
      status: 'pending',
      acceptedAt: null,
      acceptedByUserId: null,
      revokedAt: null,
    },
  })
  return invitationView(row)
}

async function pendingInvitationsForEmail(
  businessClient: BusinessModels,
  email: string,
): Promise<InvitationRecord[]> {
  const rows = await businessClient.invitation.findMany({
    where: { email, status: 'pending' },
    orderBy: { createdAt: 'asc' },
  })
  return rows.map(invitationView)
}

export async function invitationById(
  businessClient: BusinessModels,
  invitationId: string,
): Promise<InvitationRecord | null> {
  const row = await businessClient.invitation.findUnique({ where: { id: invitationId } })
  return row ? invitationView(row) : null
}

export async function pendingInvitation(
  businessClient: BusinessModels,
  workspaceId: string,
  email: string,
): Promise<InvitationRecord | null> {
  const row = await businessClient.invitation.findFirst({ where: { workspaceId, email, status: 'pending' } })
  return row ? invitationView(row) : null
}

export async function markInvitationAccepted(
  businessClient: BusinessModels,
  invitationId: string,
  acceptedByUserId: string,
): Promise<boolean> {
  const updated = await businessClient.invitation.updateMany({
    where: { id: invitationId, status: 'pending' },
    data: { status: 'accepted', acceptedAt: new Date(), acceptedByUserId },
  })
  return updated.count > 0
}

export function invitationOperations(businessClient: ConnectedBusinessClient) {
  return {
    createInvitation: (input: CreateInvitationInput) => createInvitation(businessClient, input),
    pendingInvitationsForEmail: (email: string) => pendingInvitationsForEmail(businessClient, email),
    invitationById: (invitationId: string) => invitationById(businessClient, invitationId),
    pendingInvitation: (workspaceId: string, email: string) =>
      pendingInvitation(businessClient, workspaceId, email),
    markInvitationAccepted: (invitationId: string, acceptedByUserId: string) =>
      markInvitationAccepted(businessClient, invitationId, acceptedByUserId),
    acceptPendingInvitation: async (input: {
      invitationId: string
      userId: string
      normalizedEmail: string
      membershipId: string
    }): Promise<AcceptInvitationResult> => {
      const initial = await invitationById(businessClient, input.invitationId)
      if (!initial) return { kind: 'unavailable' }
      return businessClient.$transaction(async (transactionClient) => {
        const locked = await transactionClient.workspace.updateMany({
          where: { id: initial.workspaceId },
          data: { updatedAt: new Date() },
        })
        if (locked.count === 0) return { kind: 'workspace_missing' as const }
        const invitation = await invitationById(transactionClient, input.invitationId)
        if (!invitation || invitation.status !== 'pending' || invitation.email !== input.normalizedEmail) {
          return { kind: 'unavailable' as const }
        }
        if (await membershipFor(transactionClient, invitation.workspaceId, input.userId)) {
          return { kind: 'already_member' as const }
        }
        const accepted = await markInvitationAccepted(transactionClient, invitation.id, input.userId)
        if (!accepted) return { kind: 'unavailable' as const }
        const membership = await createMembership(transactionClient, {
          id: input.membershipId,
          workspaceId: invitation.workspaceId,
          userId: input.userId,
          role: invitation.role,
        })
        return { kind: 'accepted' as const, membership }
      })
    },
  }
}
