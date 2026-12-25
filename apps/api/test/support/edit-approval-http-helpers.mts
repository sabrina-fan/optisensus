import {
  assertEditError,
  editRequest,
  type EditApprovalFixture,
  type EditApprovalView,
  type LayoutCandidateView,
} from './edit-approval-http-flow.mts'
import type { PermissionContext } from './permissions-http-flow.mts'

export function layoutCandidates(edit: EditApprovalView): LayoutCandidateView[] {
  return edit.candidates.filter((entry): entry is LayoutCandidateView => entry.kind === 'layout')
}

export function errorMessage(response: { body: unknown }): string {
  const message = (response.body as { message?: unknown }).message
  return typeof message === 'string' ? message : ''
}

export async function createBadFlowInputs(
  ctx: PermissionContext,
  fixture: EditApprovalFixture,
): Promise<void> {
  const missingBody = await editRequest(ctx, fixture.target, '', {
    method: 'POST',
    body: { animationSnapshotId: fixture.snapshot.snapshotId },
  })
  assertEditError(missingBody, 400, 'EDIT_APPROVAL_INVALID_INPUT')
  const unknownSnapshot = await editRequest(ctx, fixture.target, '', {
    method: 'POST',
    body: { animationSnapshotId: 'missing-snapshot', proposalId: fixture.proposalId },
  })
  assertEditError(unknownSnapshot, 404, 'EDIT_APPROVAL_SNAPSHOT_NOT_FOUND')
  const unknownProposal = await editRequest(ctx, fixture.target, '', {
    method: 'POST',
    body: { animationSnapshotId: fixture.snapshot.snapshotId, proposalId: 'missing-proposal' },
  })
  assertEditError(unknownProposal, 404, 'EDIT_APPROVAL_PROPOSAL_NOT_FOUND')
}
