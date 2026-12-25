import { randomUUID } from 'node:crypto'
import { EditApprovalError } from './errors.ts'
import type { ApprovalRecord, EditApprovalState } from './types.ts'

export type ApprovalDraft = {
  stage: ApprovalRecord['stage']
  decision: ApprovalRecord['decision']
  version: number
  actorUserId: string
  decidedAt: string
  snapshotDigest: string | null
  sampleRenderId: string | null
  sampleOutputSha256: string | null
  reason: string | null
  status: ApprovalRecord['status']
}

export function approvalRecordOf(draft: ApprovalDraft): ApprovalRecord {
  return {
    id: `eap_${randomUUID()}`,
    ...draft,
    invalidatedAt: null,
    invalidatedByUserId: null,
    invalidationReason: null,
    invalidatedAtVersion: null,
  }
}

type InvalidationChange = {
  status: 'invalidated' | 'revoked'
  actorUserId: string
  now: string
  reason: string
  newVersion: number
}

function invalidated(entry: ApprovalRecord, change: InvalidationChange): ApprovalRecord {
  return {
    ...entry,
    status: change.status,
    invalidatedAt: change.now,
    invalidatedByUserId: change.actorUserId,
    invalidationReason: change.reason,
    invalidatedAtVersion: change.newVersion,
  }
}

function closeActive(approvals: ApprovalRecord[], change: InvalidationChange): ApprovalRecord[] {
  return approvals.map((entry) => (entry.status === 'active' ? invalidated(entry, change) : entry))
}

export function invalidateActiveApprovals(
  approvals: ApprovalRecord[],
  actorUserId: string,
  now: string,
  reason: string,
  newVersion: number,
): ApprovalRecord[] {
  return closeActive(approvals, { status: 'invalidated', actorUserId, now, reason, newVersion })
}

export function revokeActiveApprovals(
  approvals: ApprovalRecord[],
  actorUserId: string,
  now: string,
  reason: string,
  newVersion: number,
): ApprovalRecord[] {
  return closeActive(approvals, { status: 'revoked', actorUserId, now, reason, newVersion })
}

export function activeApprovalsOf(approvals: ApprovalRecord[]): ApprovalRecord[] {
  return approvals.filter((entry) => entry.status === 'active')
}

export function activeScreenshotApprovalOf(state: EditApprovalState): ApprovalRecord | undefined {
  const snapshot = state.screenshotSnapshot
  if (!snapshot) return undefined
  return state.approvals.find(
    (entry) =>
      entry.status === 'active' &&
      entry.decision === 'approved' &&
      entry.stage === 'screenshots' &&
      entry.version === snapshot.approvedVersion &&
      entry.snapshotDigest === snapshot.digest,
  )
}

export function requireReason(raw: string): string {
  const reason = raw.trim()
  if (reason.length === 0) {
    throw new EditApprovalError('EDIT_APPROVAL_REASON_REQUIRED', '退回或撤销必须填写原因。')
  }
  if (reason.length > 500) {
    throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '原因不能超过 500 个字符。')
  }
  return reason
}

function versionMismatch(): EditApprovalError {
  return new EditApprovalError('EDIT_APPROVAL_VERSION_MISMATCH', '版本已更新，请查看左边的最新结果后再确认。')
}

export function assertFlowVersion(flow: { version: number }, version: number): void {
  if (version !== flow.version) throw versionMismatch()
}
