import {
  activeScreenshotApprovalOf,
  approvalRecordOf,
  assertFlowVersion,
  invalidateActiveApprovals,
} from './approvals.ts'
import { checkedRenderArtifact } from './artifacts.ts'
import { digestOf } from './digest.ts'
import { EditApprovalError } from './errors.ts'
import { eventDraft, freshStateFromInput, requireCreateTitle } from './fresh-state.ts'
import { digestWithoutSnapshot } from './selection.ts'
import type {
  ApprovalRecord,
  CreateFlowInput,
  EditActionResult,
  EditApprovalState,
  EditFlowSnapshot,
  LockedScreenshotSnapshot,
  RenderArtifact,
  VersionInput,
} from './types.ts'

export function initialEditFlow(input: CreateFlowInput, actorUserId: string, now: string): EditActionResult {
  const title = requireCreateTitle(input.title)
  const state = freshStateFromInput({ ...input, title }, [])
  const flow: EditFlowSnapshot = { stage: 'screenshots', version: 1, state }
  const event = eventDraft({
    flowVersion: 1,
    stage: 'flow',
    action: 'create',
    outcome: 'recorded',
    actorUserId,
    now,
    detail: {
      animationSnapshotId: state.binding.animationSnapshotId,
      animationSnapshotDigest: state.binding.animationSnapshotDigest,
      proposalId: state.binding.proposalId,
      proposalRevision: state.binding.proposalRevision,
      screenshotMode: state.screenshotMode,
      candidateIds: state.candidates.map((entry) => entry.id),
    },
  })
  return { flow, event }
}

function snapshotMatchesFlow(
  flow: EditFlowSnapshot,
  snapshot: LockedScreenshotSnapshot,
  actor: string,
): void {
  if (digestWithoutSnapshot(snapshot) !== snapshot.digest) {
    throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '截图快照摘要不一致')
  }
  const expected = {
    manualFrames: flow.state.manualFrames ?? {},
    binding: flow.state.binding,
    timeline: flow.state.timeline,
    sampleRange: flow.state.sampleRange,
    mode: flow.state.screenshotMode,
  }
  const actual = {
    manualFrames: snapshot.manualFrames ?? {},
    binding: snapshot.binding,
    timeline: snapshot.timeline,
    sampleRange: snapshot.sampleRange,
    mode: snapshot.mode,
  }
  if (digestOf(expected) !== digestOf(actual)) {
    throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '截图快照与当前版本不一致')
  }
  if (snapshot.actorUserId !== actor) {
    throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '截图确认人与当前操作人不一致')
  }
}

function assertScreenshotsStage(flow: EditFlowSnapshot): void {
  if (flow.stage === 'final') {
    throw new EditApprovalError('EDIT_APPROVAL_ALREADY_FINAL', '当前样片已经生成过成片。')
  }
  if (flow.stage !== 'screenshots') {
    throw new EditApprovalError('EDIT_APPROVAL_STAGE_INVALID', '当前阶段正在确认样片，不能重复确认截图。')
  }
}

function screenshotsApprovalEvent(
  flow: EditFlowSnapshot,
  snapshot: LockedScreenshotSnapshot,
  sample: RenderArtifact,
  meta: { actorUserId: string; now: string; nextVersion: number },
) {
  return eventDraft({
    flowVersion: meta.nextVersion,
    stage: 'screenshots',
    action: 'approve',
    outcome: 'approved',
    actorUserId: meta.actorUserId,
    now: meta.now,
    snapshotDigest: snapshot.digest,
    sampleRenderId: sample.renderId,
    detail: {
      approvedVersion: flow.version,
      slot: snapshot.layout?.slot ?? null,
      layoutKey: snapshot.layout?.layoutKey ?? null,
      frameIndices: snapshot.frames.map((entry) => entry.index),
      sampleRenderId: sample.renderId,
      sampleOutputVersionId: sample.outputVersionId,
      sampleOutputSha256: sample.outputSha256,
      sampleDurationSeconds: sample.durationSeconds,
    },
  })
}

export function completeScreenshotsApproval(
  flow: EditFlowSnapshot,
  snapshot: LockedScreenshotSnapshot,
  sample: RenderArtifact,
  actorUserId: string,
  now: string,
): EditActionResult {
  assertScreenshotsStage(flow)
  if (snapshot.approvedVersion !== flow.version) {
    throw new EditApprovalError(
      'EDIT_APPROVAL_VERSION_MISMATCH',
      '版本已更新，请查看左边的最新结果后再确认。',
    )
  }
  snapshotMatchesFlow(flow, snapshot, actorUserId)
  checkedRenderArtifact(flow, snapshot, sample, actorUserId, { kind: 'sample' })
  const nextVersion = flow.version + 1
  const approval = approvalRecordOf({
    stage: 'screenshots',
    decision: 'approved',
    version: flow.version,
    actorUserId,
    decidedAt: now,
    snapshotDigest: snapshot.digest,
    sampleRenderId: sample.renderId,
    sampleOutputSha256: sample.outputSha256,
    reason: null,
    status: 'active',
  })
  const approvals = [
    ...invalidateActiveApprovals(flow.state.approvals, actorUserId, now, '已重新确认截图', nextVersion),
    approval,
  ]
  const state: EditApprovalState = {
    ...flow.state,
    screenshotSnapshot: snapshot,
    sample,
    final: null,
    approvals,
  }
  const event = screenshotsApprovalEvent(flow, snapshot, sample, {
    actorUserId,
    now,
    nextVersion,
  })
  return { flow: { stage: 'sample', version: nextVersion, state }, event }
}

function assertSampleUsable(flow: EditFlowSnapshot): LockedScreenshotSnapshot {
  const snapshot = flow.state.screenshotSnapshot
  const sample = flow.state.sample
  if (!snapshot || !sample) {
    throw new EditApprovalError('EDIT_APPROVAL_STAGE_INVALID', '缺少锁定的截图快照或样片，请重新确认截图。')
  }
  const usable =
    sample.verification.ok &&
    sample.verification.failures.length === 0 &&
    sample.snapshotDigest === flow.state.binding.animationSnapshotDigest &&
    sample.screenshotSnapshotDigest === snapshot.digest &&
    sample.flowVersion === snapshot.approvedVersion
  if (!usable) {
    throw new EditApprovalError('EDIT_APPROVAL_RENDER_FAILED', '当前样片与锁定的截图快照不一致。')
  }
  if (!activeScreenshotApprovalOf(flow.state)) {
    throw new EditApprovalError('EDIT_APPROVAL_STAGE_INVALID', '截图确认已失效，请重新确认截图。')
  }
  return snapshot
}

export function prepareSampleApproval(
  flow: EditFlowSnapshot,
  input: VersionInput,
  actorUserId: string,
  now: string,
): ApprovalRecord {
  assertFlowVersion(flow, input.version)
  if (flow.stage === 'final') {
    throw new EditApprovalError('EDIT_APPROVAL_ALREADY_FINAL', '当前样片已经生成过成片。')
  }
  if (flow.stage !== 'sample') {
    throw new EditApprovalError('EDIT_APPROVAL_STAGE_INVALID', '请先确认截图并生成样片。')
  }
  const snapshot = assertSampleUsable(flow)
  const sample = flow.state.sample
  if (!sample) throw new EditApprovalError('EDIT_APPROVAL_STAGE_INVALID', '缺少样片，请重新确认截图。')
  return approvalRecordOf({
    stage: 'sample',
    decision: 'approved',
    version: flow.version,
    actorUserId,
    decidedAt: now,
    snapshotDigest: snapshot.digest,
    sampleRenderId: sample.renderId,
    sampleOutputSha256: sample.outputSha256,
    reason: null,
    status: 'active',
  })
}

function sampleMatchesApproval(
  flow: EditFlowSnapshot,
  approval: ApprovalRecord,
  sample: RenderArtifact,
  snapshot: LockedScreenshotSnapshot,
): boolean {
  if (sample.renderId !== approval.sampleRenderId) return false
  if (sample.outputSha256 !== approval.sampleOutputSha256) return false
  if (!sample.verification.ok || sample.verification.failures.length > 0) return false
  if (sample.flowVersion !== snapshot.approvedVersion) return false
  if (sample.snapshotDigest !== flow.state.binding.animationSnapshotDigest) return false
  return sample.screenshotSnapshotDigest === snapshot.digest
}

function approvalSampleMatches(flow: EditFlowSnapshot, approval: ApprovalRecord): void {
  const sample = flow.state.sample
  const snapshot = flow.state.screenshotSnapshot
  if (!sample || !snapshot) {
    throw new EditApprovalError('EDIT_APPROVAL_STAGE_INVALID', '缺少样片或截图快照，请重新确认截图。')
  }
  if (!sampleMatchesApproval(flow, approval, sample, snapshot)) {
    throw new EditApprovalError('EDIT_APPROVAL_RENDER_FAILED', '样片记录与确认记录不一致，请重新确认截图。')
  }
  if (!activeScreenshotApprovalOf(flow.state)) {
    throw new EditApprovalError('EDIT_APPROVAL_STAGE_INVALID', '截图确认已失效，请重新确认截图。')
  }
}

function assertSampleApprovalRecord(approval: ApprovalRecord): void {
  if (approval.status !== 'active') {
    throw new EditApprovalError('EDIT_APPROVAL_STAGE_INVALID', '样片确认已失效，请重新确认样片。')
  }
  if (approval.stage !== 'sample' || approval.decision !== 'approved') {
    throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '样片确认记录不合法')
  }
}

function assertSampleFlowStage(flow: EditFlowSnapshot): void {
  if (flow.stage === 'final') {
    throw new EditApprovalError('EDIT_APPROVAL_ALREADY_FINAL', '当前样片已经生成过成片。')
  }
  if (flow.stage !== 'sample') {
    throw new EditApprovalError('EDIT_APPROVAL_STAGE_INVALID', '请先确认截图并生成样片。')
  }
}

function sampleApprovalSnapshotOf(
  flow: EditFlowSnapshot,
  approval: ApprovalRecord,
  actorUserId: string,
): LockedScreenshotSnapshot {
  if (approval.actorUserId !== actorUserId) {
    throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '样片确认人与当前操作人不一致')
  }
  const snapshot = flow.state.screenshotSnapshot
  if (!snapshot || approval.snapshotDigest !== snapshot.digest) {
    throw new EditApprovalError('EDIT_APPROVAL_STAGE_INVALID', '样片确认与当前截图快照不一致。')
  }
  return snapshot
}

export function completeSampleApproval(
  flow: EditFlowSnapshot,
  approval: ApprovalRecord,
  final: RenderArtifact,
  actorUserId: string,
  now: string,
): EditActionResult {
  assertFlowVersion(flow, approval.version)
  assertSampleApprovalRecord(approval)
  assertSampleFlowStage(flow)
  const snapshot = sampleApprovalSnapshotOf(flow, approval, actorUserId)
  approvalSampleMatches(flow, approval)
  checkedRenderArtifact(flow, snapshot, final, actorUserId, { kind: 'final', approvalId: approval.id })
  const nextVersion = flow.version + 1
  const state: EditApprovalState = {
    ...flow.state,
    approvals: [...flow.state.approvals, approval],
    final,
  }
  const sampleId = flow.state.sample?.renderId ?? null
  const event = eventDraft({
    flowVersion: nextVersion,
    stage: 'sample',
    action: 'approve',
    outcome: 'approved',
    actorUserId,
    now,
    snapshotDigest: snapshot.digest,
    sampleRenderId: sampleId,
    finalRenderId: final.renderId,
    detail: {
      approvedVersion: flow.version,
      approvalId: approval.id,
      sampleRenderId: sampleId,
      finalRenderId: final.renderId,
      finalOutputVersionId: final.outputVersionId,
      finalOutputSha256: final.outputSha256,
    },
  })
  return { flow: { stage: 'final', version: nextVersion, state }, event }
}
