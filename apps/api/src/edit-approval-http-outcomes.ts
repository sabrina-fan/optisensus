import { randomUUID } from 'node:crypto'
import type { EditApprovalContextService } from './edit-approval-context.service.js'
import { EditApprovalError } from './edit-approval/errors.js'
import { editApprovalScopeOf, type EditApprovalHttpScope } from './edit-approval-http-support.js'
import { verificationFacts } from './edit-approval-http-helpers.js'
import type { ApprovalBody } from './edit-approval/input.js'
import type {
  CreateFlowInput,
  EditActionResult,
  EditApprovalFlowRecord,
  LockedScreenshotSnapshot,
  RenderArtifact,
} from './edit-approval/types.js'
import { requestDigestOf } from './observability-records.js'

export type SavedOutcome = {
  record: EditApprovalFlowRecord
  result: EditActionResult
  snapshot: LockedScreenshotSnapshot | null
  artifact: RenderArtifact | null
}

export function invalidApprovalInput(): EditApprovalError {
  return new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '请求参数不合法')
}

export function lockInputOf(body: ApprovalBody) {
  return {
    version: body.version,
    ...(body.slot === null ? {} : { slot: body.slot }),
    ...(body.frameIndices === null ? {} : { frameIndices: body.frameIndices }),
  }
}

export function createdFlowRecord(
  scope: EditApprovalHttpScope,
  resolved: CreateFlowInput,
  outcome: EditActionResult,
  now: string,
): EditApprovalFlowRecord {
  const flow = outcome.flow
  return {
    id: `eda_${randomUUID()}`,
    scope: editApprovalScopeOf(scope),
    animationSnapshotId: resolved.binding.animationSnapshotId,
    animationSnapshotDigest: resolved.binding.animationSnapshotDigest,
    proposalId: resolved.binding.proposalId,
    proposalRevision: resolved.binding.proposalRevision,
    proposalBindingKey: resolved.binding.proposalBindingKey,
    screenshotMode: flow.state.screenshotMode,
    stage: flow.stage,
    version: flow.version,
    state: flow.state,
    createdByUserId: scope.userId,
    createdAt: now,
    updatedByUserId: scope.userId,
    updatedAt: now,
  }
}

export function approvalActionName(parsed: ApprovalBody): string {
  if (parsed.decision === 'reject') return 'reject_edit_stage'
  return parsed.stage === 'screenshots' ? 'approve_edit_screenshots' : 'approve_edit_sample'
}

export async function auditApprovalOutcome(
  context: EditApprovalContextService,
  scope: EditApprovalHttpScope,
  input: {
    action: string
    body: unknown
    started: number
    outcome: SavedOutcome
    extra: Record<string, unknown>
  },
): Promise<void> {
  const { action, body, started, outcome, extra } = input
  await context.audit(scope, action, {
    resourceType: 'edit_approval',
    resourceId: outcome.record.id,
    requestDigest: requestDigestOf(body),
    durationMs: Date.now() - started,
    resultSummary: {
      editId: outcome.record.id,
      stage: outcome.result.flow.stage,
      version: outcome.result.flow.version,
      snapshotDigest: outcome.snapshot?.digest ?? outcome.result.event.snapshotDigest,
      ...verificationFacts(outcome.result),
      ...extra,
    },
  })
}
