import { EditApprovalError } from './edit-approval/errors.js'
import type { EditApprovalStore } from './edit-approval-store.js'
import type {
  EditActionResult,
  EditApprovalFlowRecord,
  EditApprovalScope,
  EditFlowSnapshot,
} from './edit-approval/types.js'

export function flowSnapshotOf(record: EditApprovalFlowRecord): EditFlowSnapshot {
  return { stage: record.stage, version: record.version, state: record.state }
}

export function editedRecord(
  record: EditApprovalFlowRecord,
  result: Pick<EditActionResult, 'flow'>,
  actorUserId: string,
  now: string,
): EditApprovalFlowRecord {
  const { state, stage, version } = result.flow
  const binding = state.binding
  return {
    ...record,
    animationSnapshotId: binding.animationSnapshotId,
    animationSnapshotDigest: binding.animationSnapshotDigest,
    proposalId: binding.proposalId,
    proposalRevision: binding.proposalRevision,
    proposalBindingKey: binding.proposalBindingKey,
    screenshotMode: state.screenshotMode,
    stage,
    version,
    state,
    updatedByUserId: actorUserId,
    updatedAt: now,
  }
}

export async function persistResult(
  store: EditApprovalStore,
  scope: EditApprovalScope,
  record: EditApprovalFlowRecord,
  result: EditActionResult,
  meta: { actorUserId: string; now: string },
): Promise<EditApprovalFlowRecord> {
  const next = editedRecord(record, result, meta.actorUserId, meta.now)
  const saved = await store.saveFlow({
    scope,
    expectedVersion: record.version,
    record: next,
    event: result.event,
  })
  if (saved.kind === 'saved') return saved.record
  if (saved.kind === 'stale') {
    throw new EditApprovalError(
      'EDIT_APPROVAL_VERSION_MISMATCH',
      '版本已更新，请查看左边的最新结果后再确认。',
    )
  }
  throw new EditApprovalError('EDIT_APPROVAL_NOT_FOUND', '审批流程不存在或无权访问')
}

export async function loadFlow(
  store: EditApprovalStore,
  scope: EditApprovalScope,
  editId: string,
): Promise<EditApprovalFlowRecord> {
  const record = await store.findFlow(scope, editId)
  if (!record) {
    throw new EditApprovalError('EDIT_APPROVAL_NOT_FOUND', '审批流程不存在或无权访问')
  }
  return record
}

export function verificationFacts(result: EditActionResult): Record<string, unknown> {
  const artifact = result.flow.state.final ?? result.flow.state.sample
  if (!artifact) return {}
  return {
    renderId: artifact.renderId,
    outputVersionId: artifact.outputVersionId,
    outputSha256: artifact.outputSha256,
    outputBytes: artifact.outputBytes,
    checks: artifact.verification.passed,
    checkTotal: artifact.verification.total,
  }
}
