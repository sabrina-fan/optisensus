import assert from 'node:assert/strict'
import {
  EditApprovalError,
  completeSampleApproval,
  completeScreenshotsApproval,
  initialEditFlow,
  lockScreenshotSnapshot,
  prepareSampleApproval,
} from '../../src/edit-approval/index.ts'
import type {
  EditApprovalErrorCode,
  EditBinding,
  EditFlowSnapshot,
  EditTimeline,
  LayoutSeed,
  ReferenceFrameRef,
  RenderArtifact,
} from '../../src/edit-approval/index.ts'

export const ACTOR = 'usr_approver'
export const NOW = '2026-12-24T00:00:00.000Z'
export const LATER = '2026-12-24T00:05:00.000Z'

export const timeline: EditTimeline = { width: 160, height: 90, fps: 2, frames: 20, durationSeconds: 10 }

export const layoutSeed: LayoutSeed = {
  layoutKey: 'index-board',
  title: '索引看板风格提案',
  palette: ['#1f3a5f', '#eef3f7', '#e0a458'],
  typography: '紧凑无衬线正文配粗体分区标题',
  motionNotes: ['卡片依次入场', '分区切换保持网格位置稳定'],
}

export const layoutBinding: EditBinding = {
  animationSnapshotId: 'ans_1',
  animationSnapshotDigest: 'a'.repeat(64),
  animationTitle: '合成动画快照',
  proposalId: 'sty_1',
  proposalRevision: 1,
  proposalBindingKey: 'b'.repeat(64),
  proposalTitle: '索引看板风格提案',
  proposalKind: 'layouts',
  proposalLayoutKey: 'index-board',
  analysisId: null,
  referenceInterval: null,
  referenceSource: null,
}

export const referenceInterval = { startSeconds: 0.5, endSeconds: 2 }

export const referenceBinding: EditBinding = {
  ...layoutBinding,
  proposalId: 'sty_ref',
  proposalTitle: '参考片风格提案',
  proposalKind: 'reference',
  proposalBindingKey: 'c'.repeat(64),
  analysisId: 'rfa_1',
  referenceInterval,
  referenceSource: {
    assetId: 'ast_ref',
    versionId: 'asv_ref',
    fileName: 'reference.mp4',
    sha256: 'd'.repeat(64),
    durationSeconds: '3',
  },
}

const frameFractions = [0.12, 0.34, 0.6, 0.82]

function referenceFrame(index: number): ReferenceFrameRef {
  const fraction = frameFractions[index] ?? 0
  const point = 0.5 + 1.5 * fraction
  return {
    index,
    fraction,
    requestedSeconds: point.toFixed(2),
    pointSeconds: point.toFixed(2),
    actualSeconds: point.toFixed(2),
    versionId: `rfv_${index}`,
    fileName: `reference-keyframe-${index + 1}.jpg`,
    sha256: `${index + 1}`.repeat(64).slice(0, 64),
    byteSize: 1000 + index,
    width: 640,
    height: 360,
  }
}

export const referenceFrames = [0, 1, 2, 3].map(referenceFrame)

export function layoutInput(seed: LayoutSeed = layoutSeed, binding: EditBinding = layoutBinding) {
  return {
    title: seed.title,
    binding,
    timeline,
    layoutSeed: seed,
    referenceFrames: [] as ReferenceFrameRef[],
  }
}

export function referenceInput() {
  return {
    title: '参考片风格提案',
    binding: referenceBinding,
    timeline,
    layoutSeed: null,
    referenceFrames,
  }
}

export function sampleArtifact(
  flow: EditFlowSnapshot,
  snapshot: { digest: string },
  overrides: Partial<RenderArtifact> = {},
): RenderArtifact {
  return {
    renderId: 'anr_sample_1',
    outputVersionId: 'plv_sample_1',
    outputSha256: 'e'.repeat(64),
    outputBytes: 2048,
    fileName: 'preview-1.mp4',
    width: 160,
    height: 90,
    fps: 2,
    frames: 20,
    durationSeconds: 10,
    verification: { ok: true, passed: 17, total: 17, failures: [] },
    snapshotDigest: flow.state.binding.animationSnapshotDigest,
    screenshotSnapshotDigest: snapshot.digest,
    flowVersion: flow.version,
    actorUserId: ACTOR,
    createdAt: NOW,
    approvalId: null,
    approvedByUserId: null,
    ...overrides,
  }
}

export function finalArtifact(
  flow: EditFlowSnapshot,
  approval: { id: string; snapshotDigest: string | null; actorUserId: string },
  overrides: Partial<RenderArtifact> = {},
): RenderArtifact {
  return {
    renderId: 'anr_final_1',
    outputVersionId: 'plv_final_1',
    outputSha256: 'f'.repeat(64),
    outputBytes: 4096,
    fileName: 'final-1.mp4',
    width: 160,
    height: 90,
    fps: 2,
    frames: 20,
    durationSeconds: 10,
    verification: { ok: true, passed: 17, total: 17, failures: [] },
    snapshotDigest: flow.state.binding.animationSnapshotDigest,
    screenshotSnapshotDigest: approval.snapshotDigest ?? '',
    flowVersion: flow.version,
    actorUserId: ACTOR,
    createdAt: LATER,
    approvalId: approval.id,
    approvedByUserId: approval.actorUserId,
    ...overrides,
  }
}

export function expectCode(
  fn: () => unknown,
  code: EditApprovalErrorCode,
  message?: RegExp,
): EditApprovalError {
  let caught: unknown
  try {
    fn()
  } catch (error) {
    caught = error
  }
  assert.ok(caught instanceof EditApprovalError, `expected EditApprovalError ${code}`)
  assert.equal(caught.code, code)
  if (message) assert.match(caught.message, message)
  return caught
}

export function runLayoutToFinal(): { flow: EditFlowSnapshot; sampleApprovalId: string } {
  const created = initialEditFlow(layoutInput(), ACTOR, NOW)
  assert.equal(created.event.action, 'create')
  const snapshot = lockScreenshotSnapshot(created.flow, { version: 1, slot: 'B' }, ACTOR, NOW)
  const sample = sampleArtifact(created.flow, snapshot)
  const afterShots = completeScreenshotsApproval(created.flow, snapshot, sample, ACTOR, NOW)
  const approval = prepareSampleApproval(afterShots.flow, { version: 2 }, ACTOR, NOW)
  const final = finalArtifact(afterShots.flow, approval)
  const done = completeSampleApproval(afterShots.flow, approval, final, ACTOR, LATER)
  return { flow: done.flow, sampleApprovalId: approval.id }
}
