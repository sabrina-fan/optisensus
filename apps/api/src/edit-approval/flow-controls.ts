import {
  activeApprovalsOf,
  approvalRecordOf,
  assertFlowVersion,
  invalidateActiveApprovals,
  requireReason,
  revokeActiveApprovals,
} from './approvals.ts'
import { nextCandidates } from './candidates.ts'
import { digestOf } from './digest.ts'
import { EditApprovalError } from './errors.ts'
import { eventDraft, freshStateFromInput, requireCreateTitle } from './fresh-state.ts'
import type {
  CreateFlowInput,
  EditActionResult,
  EditApprovalState,
  EditFlowSnapshot,
  ReviseInput,
  StageRejectInput,
  VersionInput,
  VersionReasonInput,
} from './types.ts'

type ReasonedDecision = {
  actorUserId: string
  now: string
  reason: string
  nextVersion: number
}

function approvalWithReason(
  flow: EditFlowSnapshot,
  input: StageRejectInput,
  decision: ReasonedDecision,
): EditApprovalState {
  const { actorUserId, now, reason, nextVersion } = decision
  const priorSnapshot = flow.state.screenshotSnapshot
  const priorSample = flow.state.sample
  const base = invalidateActiveApprovals(
    flow.state.approvals,
    actorUserId,
    now,
    `驳回：${reason}`,
    nextVersion,
  )
  const rejection = approvalRecordOf({
    stage: input.stage,
    decision: 'rejected',
    version: flow.version,
    actorUserId,
    decidedAt: now,
    snapshotDigest: priorSnapshot?.digest ?? null,
    sampleRenderId: input.stage === 'sample' ? (priorSample?.renderId ?? null) : null,
    sampleOutputSha256: input.stage === 'sample' ? (priorSample?.outputSha256 ?? null) : null,
    reason,
    status: 'rejected',
  })
  return {
    ...flow.state,
    screenshotSnapshot: null,
    sample: null,
    final: null,
    approvals: [...base, rejection],
  }
}

function rejectEventDraft(
  flow: EditFlowSnapshot,
  input: StageRejectInput,
  state: EditApprovalState,
  decision: ReasonedDecision,
) {
  const { actorUserId, now, reason, nextVersion } = decision
  return eventDraft({
    flowVersion: nextVersion,
    stage: input.stage,
    action: 'reject',
    outcome: 'rejected',
    actorUserId,
    now,
    reason,
    snapshotDigest: flow.state.screenshotSnapshot?.digest ?? null,
    sampleRenderId: flow.state.sample?.renderId ?? null,
    finalRenderId: flow.state.final?.renderId ?? null,
    detail: {
      rejectedVersion: flow.version,
      rejectedStage: input.stage,
      approvalId: state.approvals.at(-1)?.id ?? null,
    },
  })
}

export function rejectStage(
  flow: EditFlowSnapshot,
  input: StageRejectInput,
  actorUserId: string,
  now: string,
): EditActionResult {
  assertFlowVersion(flow, input.version)
  if (flow.stage === 'final') {
    throw new EditApprovalError('EDIT_APPROVAL_ALREADY_FINAL', '当前样片已经生成过成片。')
  }
  if (flow.stage !== input.stage) {
    throw new EditApprovalError('EDIT_APPROVAL_STAGE_INVALID', '当前审批阶段与退回阶段不一致。')
  }
  const reason = requireReason(input.reason)
  const decision = { actorUserId, now, reason, nextVersion: flow.version + 1 }
  const state = approvalWithReason(flow, input, decision)
  const event = rejectEventDraft(flow, input, state, decision)
  return { flow: { stage: 'screenshots', version: decision.nextVersion, state }, event }
}

export function revokeApprovals(
  flow: EditFlowSnapshot,
  input: VersionReasonInput,
  actorUserId: string,
  now: string,
): EditActionResult {
  assertFlowVersion(flow, input.version)
  const reason = requireReason(input.reason)
  const active = activeApprovalsOf(flow.state.approvals)
  if (active.length === 0) {
    throw new EditApprovalError('EDIT_APPROVAL_NOT_ACTIVE', '当前没有可撤销的确认。')
  }
  const nextVersion = flow.version + 1
  const approvals = revokeActiveApprovals(flow.state.approvals, actorUserId, now, reason, nextVersion)
  const state: EditApprovalState = {
    ...flow.state,
    screenshotSnapshot: null,
    sample: null,
    final: null,
    approvals,
  }
  const event = eventDraft({
    flowVersion: nextVersion,
    stage: flow.stage,
    action: 'revoke',
    outcome: 'revoked',
    actorUserId,
    now,
    reason,
    snapshotDigest: flow.state.screenshotSnapshot?.digest ?? null,
    sampleRenderId: flow.state.sample?.renderId ?? null,
    finalRenderId: flow.state.final?.renderId ?? null,
    detail: {
      revokedVersion: flow.version,
      previousStage: flow.stage,
      revokedApprovalIds: active.map((entry) => entry.id),
    },
  })
  return { flow: { stage: 'screenshots', version: nextVersion, state }, event }
}

export function rechooseCandidates(
  flow: EditFlowSnapshot,
  input: VersionInput,
  actorUserId: string,
  now: string,
): EditActionResult {
  assertFlowVersion(flow, input.version)
  const next = nextCandidates(flow.state)
  const nextVersion = flow.version + 1
  const reason = flow.state.screenshotMode === 'layouts' ? '排版方案已更换' : '参考帧方案已更换'
  const approvals = invalidateActiveApprovals(flow.state.approvals, actorUserId, now, reason, nextVersion)
  const state: EditApprovalState = {
    ...flow.state,
    manualFrames: {},
    candidates: next.candidates,
    seen: next.seen,
    layoutRound: next.layoutRound,
    screenshotSnapshot: null,
    sample: null,
    final: null,
    approvals,
  }
  const event = eventDraft({
    flowVersion: nextVersion,
    stage: flow.stage,
    action: 'rechoose',
    outcome: 'recorded',
    actorUserId,
    now,
    snapshotDigest: flow.state.screenshotSnapshot?.digest ?? null,
    detail: {
      previousVersion: flow.version,
      previousStage: flow.stage,
      layoutRound: next.layoutRound,
      candidateIds: next.candidates.map((entry) => entry.id),
    },
  })
  return { flow: { stage: 'screenshots', version: nextVersion, state }, event }
}

function changeDigestOf(input: {
  binding: ReviseInput['binding']
  timeline: ReviseInput['timeline']
  layoutSeed: ReviseInput['layoutSeed']
  referenceFrames: ReviseInput['referenceFrames']
}): string {
  return digestOf({
    binding: input.binding,
    timeline: input.timeline,
    layoutSeed: input.layoutSeed,
    referenceFrames: input.referenceFrames,
  })
}

function revisedInputOf(flow: EditFlowSnapshot, input: ReviseInput): CreateFlowInput {
  const title = requireCreateTitle(input.binding.proposalTitle || flow.state.title)
  return {
    title,
    binding: input.binding,
    timeline: input.timeline,
    layoutSeed: input.layoutSeed,
    referenceFrames: input.referenceFrames,
  }
}

function withOriginal(flow: EditFlowSnapshot, input: ReviseInput): ReviseInput {
  const existing = flow.state.binding.original
  const original = input.binding.original ?? existing
  if (!original) return input
  if (
    !existing ||
    original.assetId !== existing.assetId ||
    original.versionId !== existing.versionId ||
    original.referenceId !== existing.referenceId
  ) {
    throw new EditApprovalError('EDIT_EDITOR_REVISION_MISMATCH', '换版须沿用同一原片和项目引用')
  }

  const reference = input.binding.referenceSource
  if (reference && (reference.assetId === original.assetId || reference.sha256 === original.sha256)) {
    throw new EditApprovalError('EDIT_ORIGINAL_INVALID', '原片不能同时作为本工程参考片')
  }
  return { ...input, binding: { ...input.binding, original }, timeline: original.timeline }
}

export function reviseFlow(
  flow: EditFlowSnapshot,
  input: ReviseInput,
  actorUserId: string,
  now: string,
): EditActionResult {
  assertFlowVersion(flow, input.version)
  input = withOriginal(flow, input)
  const current = changeDigestOf({
    binding: flow.state.binding,
    timeline: flow.state.timeline,
    layoutSeed: flow.state.layoutSeed,
    referenceFrames: flow.state.referenceFrames,
  })
  const next = changeDigestOf(input)
  if (current === next) {
    throw new EditApprovalError('EDIT_APPROVAL_NO_CHANGE', '新版本输入与当前版本一致，无需换版。')
  }
  const nextVersion = flow.version + 1
  const approvals = invalidateActiveApprovals(
    flow.state.approvals,
    actorUserId,
    now,
    '版本已更换',
    nextVersion,
  )
  const state = freshStateFromInput(revisedInputOf(flow, input), approvals)
  const event = eventDraft({
    flowVersion: nextVersion,
    stage: flow.stage,
    action: 'revise',
    outcome: 'recorded',
    actorUserId,
    now,
    detail: {
      previousVersion: flow.version,
      previousStage: flow.stage,
      previousAnimationSnapshotId: flow.state.binding.animationSnapshotId,
      animationSnapshotId: state.binding.animationSnapshotId,
      animationSnapshotDigest: state.binding.animationSnapshotDigest,
      previousProposalId: flow.state.binding.proposalId,
      proposalId: state.binding.proposalId,
      proposalRevision: state.binding.proposalRevision,
      candidateIds: state.candidates.map((entry) => entry.id),
    },
  })
  return { flow: { stage: 'screenshots', version: nextVersion, state }, event }
}
