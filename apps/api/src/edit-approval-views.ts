import { displayChoices } from './edit-approval/display.js'
import { cardBoxes } from './render/card-layout.js'
import type { AnimationPlayback } from './animation-platform.service.js'
import { frameCandidateOf } from './edit-approval/candidates.js'
import type { EditPlaybackBundle } from './edit-approval-render.service.js'
import type {
  ApprovalRecord,
  EditApprovalCheckpointRecord,
  EditApprovalEventRecord,
  EditApprovalFlowRecord,
  EditCandidate,
  FrameCandidate,
  LockedScreenshotSnapshot,
  RenderArtifact,
} from './edit-approval/types.js'
import type { ReferencePlayback } from './reference-proposals/types.js'

type Playback = AnimationPlayback | ReferencePlayback

function playbackOf(value: Playback | null | undefined): Record<string, unknown> | undefined {
  if (!value) return undefined
  return {
    url: value.url,
    method: value.method,
    expiresAt: value.expiresAt,
    purpose: value.purpose,
    versionId: value.versionId,
  }
}

function layoutCandidateView(candidate: EditCandidate): Record<string, unknown> {
  if (candidate.kind !== 'layout') return {}
  return {
    kind: candidate.kind,
    id: candidate.id,
    slot: candidate.slot,
    layoutKey: candidate.layoutKey,
    name: candidate.name,
    family: candidate.family,
    description: candidate.description,
    palette: [...candidate.palette],
    typography: candidate.typography,
    motionNotes: [...candidate.motionNotes],
    variant: candidate.variant,
    boxes: cardBoxes(candidate),
  }
}

function frameCandidateView(
  candidate: FrameCandidate,
  playbacks: Record<string, ReferencePlayback>,
): Record<string, unknown> {
  const playback = playbackOf(playbacks[candidate.versionId])
  return {
    kind: 'frame',
    id: candidate.id,
    index: candidate.index,
    fraction: candidate.fraction,
    requestedSeconds: candidate.requestedSeconds,
    pointSeconds: candidate.pointSeconds,
    actualSeconds: candidate.actualSeconds,
    versionId: candidate.versionId,
    fileName: candidate.fileName,
    sha256: candidate.sha256,
    byteSize: candidate.byteSize,
    width: candidate.width,
    height: candidate.height,
    range: { ...candidate.range },
    ...(playback === undefined ? {} : { playback }),
  }
}

function candidateView(
  candidate: EditCandidate,
  playbacks: Record<string, ReferencePlayback>,
): Record<string, unknown> {
  return candidate.kind === 'layout'
    ? layoutCandidateView(candidate)
    : frameCandidateView(candidate, playbacks)
}

function lockedSnapshotView(
  snapshot: LockedScreenshotSnapshot,
  playbacks: Record<string, ReferencePlayback>,
): Record<string, unknown> {
  return {
    formatVersion: snapshot.formatVersion,
    mode: snapshot.mode,
    approvedVersion: snapshot.approvedVersion,
    lockedAt: snapshot.lockedAt,
    actorUserId: snapshot.actorUserId,
    binding: snapshot.binding,
    timeline: snapshot.timeline,
    sampleRange: snapshot.sampleRange,
    layout: snapshot.layout,
    frames: snapshot.frames.map((frame) => frameCandidateView(frame, playbacks)),
    digest: snapshot.digest,
  }
}

function artifactView(artifact: RenderArtifact, playback: AnimationPlayback | null): Record<string, unknown> {
  const granted = playbackOf(playback)
  return {
    renderId: artifact.renderId,
    outputVersionId: artifact.outputVersionId,
    outputSha256: artifact.outputSha256,
    outputBytes: artifact.outputBytes,
    ...(artifact.subtitleSrt === undefined ? {} : { subtitleSrt: artifact.subtitleSrt }),
    fileName: artifact.fileName,
    width: artifact.width,
    height: artifact.height,
    fps: artifact.fps,
    frames: artifact.frames,
    durationSeconds: artifact.durationSeconds,
    verification: { ...artifact.verification, failures: [...artifact.verification.failures] },
    snapshotDigest: artifact.snapshotDigest,
    screenshotSnapshotDigest: artifact.screenshotSnapshotDigest,
    flowVersion: artifact.flowVersion,
    actorUserId: artifact.actorUserId,
    createdAt: artifact.createdAt,
    approvalId: artifact.approvalId,
    approvedByUserId: artifact.approvedByUserId,
    ...(granted === undefined ? {} : { playback: granted }),
  }
}

function approvalView(record: ApprovalRecord): Record<string, unknown> {
  return { ...record }
}

function eventView(record: EditApprovalEventRecord): Record<string, unknown> {
  return {
    eventId: record.id,
    flowVersion: record.flowVersion,
    stage: record.stage,
    action: record.action,
    outcome: record.outcome,
    actorUserId: record.actorUserId,
    reason: record.reason,
    snapshotDigest: record.snapshotDigest,
    sampleRenderId: record.sampleRenderId,
    finalRenderId: record.finalRenderId,
    detail: record.detail,
    createdAt: record.createdAt,
  }
}

export function flowSummaryView(record: EditApprovalFlowRecord): Record<string, unknown> {
  const state = record.state
  return {
    editId: record.id,
    title: state.title,
    stage: record.stage,
    version: record.version,
    screenshotMode: record.screenshotMode,
    animationSnapshotId: record.animationSnapshotId,
    animationSnapshotDigest: record.animationSnapshotDigest,
    animationTitle: state.binding.animationTitle,
    proposalId: record.proposalId,
    proposalRevision: record.proposalRevision,
    proposalBindingKey: record.proposalBindingKey,
    proposalTitle: state.binding.proposalTitle,
    sampleOutputSha256: state.sample?.outputSha256 ?? null,
    finalOutputSha256: state.final?.outputSha256 ?? null,
    finalRenderId: state.final?.renderId ?? null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    createdByUserId: record.createdByUserId,
    updatedByUserId: record.updatedByUserId,
  }
}

function checkpointView(checkpoint: EditApprovalCheckpointRecord | null): Record<string, unknown> | null {
  if (!checkpoint) return null
  return {
    checkpointId: checkpoint.id,
    flowVersion: checkpoint.flowVersion,
    stage: checkpoint.stage,
    targetStage: checkpoint.targetStage,
    selection: checkpoint.selection,
    status: checkpoint.status,
    createdByUserId: checkpoint.createdByUserId,
    createdAt: checkpoint.createdAt,
    consumedByUserId: checkpoint.consumedByUserId,
    consumedAt: checkpoint.consumedAt,
    consumedFlowVersion: checkpoint.consumedFlowVersion,
    resumeCount: checkpoint.resumeCount,
  }
}

export function flowDetailView(
  record: EditApprovalFlowRecord,
  events: EditApprovalEventRecord[],
  playbacks: EditPlaybackBundle,
  activeCheckpoint: EditApprovalCheckpointRecord | null = null,
): Record<string, unknown> {
  const state = record.state
  return {
    ...flowSummaryView(record),
    binding: state.binding,
    timeline: state.timeline,
    sampleRange: state.sampleRange,
    candidates: state.candidates.map((candidate) => candidateView(candidate, playbacks.frames)),
    referenceFrames: state.referenceFrames.map((frame) =>
      frameCandidateView(
        frameCandidateOf(frame, {
          startSeconds: state.sampleRange.startSeconds,
          endSeconds: state.sampleRange.endSeconds,
        }),
        playbacks.frames,
      ),
    ),
    referenceFrameCount: state.referenceFrames.length,
    layoutRound: state.layoutRound,
    seenCount: state.seen.length,
    ...(record.stage === 'screenshots' ? { displayFrames: displayChoices(state) } : {}),
    screenshotSnapshot: state.screenshotSnapshot
      ? lockedSnapshotView(state.screenshotSnapshot, playbacks.frames)
      : null,
    approvals: state.approvals.map(approvalView),
    sample: state.sample ? artifactView(state.sample, playbacks.sample) : null,
    final: state.final ? artifactView(state.final, playbacks.final) : null,
    paused: activeCheckpoint?.status === 'active',
    checkpoint: checkpointView(activeCheckpoint),
    events: events.map(eventView),
  }
}
