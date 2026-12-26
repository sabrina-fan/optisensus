import { runAdapter } from '../adapter.mts'
import {
  initialEditFlow,
  lockScreenshotSnapshot,
  validateReferenceSelection,
  completeScreenshotsApproval,
  prepareSampleApproval,
  completeSampleApproval,
  reviseFlow,
  revokeApprovals,
  EditApprovalError,
  type CreateFlowInput,
  type EditFlowSnapshot,
  type RenderArtifact,
} from '../../../apps/api/src/edit-approval/index.ts'

const now = '2026-01-01T00:00:00Z'
const range = { startSeconds: 0, endSeconds: 10 }
const timeline = { width: 640, height: 360, fps: 30, frames: 300, durationSeconds: 10 }
const draft: CreateFlowInput = {
  title: '路线',
  timeline,
  layoutSeed: null,
  binding: {
    animationSnapshotId: 'anim',
    animationSnapshotDigest: 'a'.repeat(64),
    animationTitle: '路线',
    proposalId: 'route',
    proposalRevision: 1,
    proposalBindingKey: 'b'.repeat(64),
    proposalTitle: '地图',
    proposalKind: 'reference',
    proposalLayoutKey: 'atlas-route',
    analysisId: 'analysis',
    referenceInterval: range,
    referenceSource: {
      assetId: 'video',
      versionId: 'v1',
      fileName: 'road.mp4',
      sha256: 'c'.repeat(64),
      durationSeconds: '10',
    },
  },
  referenceFrames: [1.2, 3.4, 6, 8.2].map((time, index) => ({
    index,
    fraction: time / 10,
    requestedSeconds: String(time),
    pointSeconds: String(time),
    actualSeconds: String(time),
    versionId: 'frame-' + index,
    fileName: index + '.jpg',
    sha256: String(index).repeat(64),
    byteSize: 512,
    width: 640,
    height: 360,
  })),
}

function attempt<T>(operation: () => T) {
  try {
    return operation()
  } catch (error) {
    if (
      error instanceof EditApprovalError &&
      [
        'EDIT_APPROVAL_REFERENCE_FRAMES_INVALID',
        'EDIT_APPROVAL_STAGE_INVALID',
        'EDIT_APPROVAL_VERSION_MISMATCH',
      ].includes(error.code)
    )
      return error.code
    throw error
  }
}
function summary({ stage, state }: EditFlowSnapshot) {
  return {
    stage,
    reviews: state.approvals.map((a) => [a.stage, a.actorUserId, a.status]),
    render: state.final?.renderId ?? null,
  }
}

function preview(flowVersion: number, screenshotSnapshotDigest: string): RenderArtifact {
  return {
    ...timeline,
    renderId: 'preview',
    outputVersionId: 'preview-v1',
    outputSha256: 'd'.repeat(64),
    outputBytes: 4096,
    fileName: 'preview.mp4',
    verification: { ok: true, passed: 1, total: 1, failures: [] },
    snapshotDigest: draft.binding.animationSnapshotDigest,
    screenshotSnapshotDigest,
    flowVersion,
    actorUserId: 'image',
    createdAt: now,
    approvalId: null,
    approvedByUserId: null,
  }
}

type Input = { frames: number[] } | { mixed: true } | { action: 'skip' | 'approve' | 'revise' | 'revoke' }
await runAdapter((input: Input) => {
  const { flow } = initialEditFlow(draft, 'editor', now)
  const lock = (frameIndices: number[]) =>
    lockScreenshotSnapshot(flow, { version: flow.version, frameIndices }, 'image', now)
  if ('frames' in input) return attempt(() => lock(input.frames).frames.map((f) => f.index))
  const snapshot = lock([0, 1, 2])
  if ('mixed' in input) {
    const frames = snapshot.frames.map((f, i) => (i === 2 ? { ...f, range: { ...range, endSeconds: 9 } } : f))
    return attempt(() => {
      validateReferenceSelection(frames, range)
      return frames.map((f) => f.index)
    })
  }
  if (input.action === 'skip')
    return attempt(() => prepareSampleApproval(flow, { version: flow.version }, 'video', now).decision)
  const sample = preview(flow.version, snapshot.digest)
  const pending = completeScreenshotsApproval(flow, snapshot, sample, 'image', now).flow
  const approval = prepareSampleApproval(pending, { version: pending.version }, 'video', now)
  const movie = {
    ...sample,
    renderId: 'movie',
    outputVersionId: 'movie-v1',
    outputSha256: 'e'.repeat(64),
    fileName: 'movie.mp4',
    flowVersion: pending.version,
    actorUserId: 'video',
    approvalId: approval.id,
    approvedByUserId: 'video',
  }
  const finish = (current: EditFlowSnapshot) =>
    completeSampleApproval(current, approval, movie, 'video', now).flow
  if (input.action === 'approve') return summary(finish(pending))
  const changed =
    input.action === 'revise'
      ? reviseFlow(
          pending,
          { ...draft, version: pending.version, binding: { ...draft.binding, proposalRevision: 2 } },
          'editor',
          now,
        )
      : revokeApprovals(pending, { version: pending.version, reason: '重新审核' }, 'image', now)
  return {
    ...summary(changed.flow),
    sample: changed.flow.state.sample,
    reuse: attempt(() => finish(changed.flow).stage),
  }
})
