import type {
  EditApprovalDetail,
  EditApprovalOptions,
  EditApprovalSummary,
  EditFrameCandidate,
  EditLayoutCandidate,
} from '../../lib/edit-approval-types.ts'

export function layoutCandidateOf(slot: 'A' | 'B' | 'C', key: string): EditLayoutCandidate {
  return {
    kind: 'layout',
    id: `candidate-layout-${slot}`,
    slot,
    layoutKey: key,
    name: `${key} 名称`,
    family: `${key}-family`,
    description: '合成排版说明',
    palette: ['#121417', '#f2efe9', '#7fb7be'],
    typography: '大字号标题',
    motionNotes: ['主体缓慢推近'],
    variant: 0,
  }
}

export function frameCandidateOf(index: number): EditFrameCandidate {
  return {
    kind: 'frame',
    id: `candidate-frame-${index}`,
    index,
    fraction: 0.25 + index * 0.2,
    requestedSeconds: `${index + 1}/2`,
    pointSeconds: `${index + 3}/4`,
    actualSeconds: `${17 + index * 5}/25`,
    versionId: `frame-version-${index}`,
    fileName: `keyframe-${index + 1}.jpg`,
    sha256: `frame-sha-${index}`,
    byteSize: 96,
    width: 640,
    height: 360,
    range: { startSeconds: 0.5, endSeconds: 2 },
    playback: {
      url: `http://127.0.0.1:9999/frame/${index}`,
      method: 'GET',
      purpose: 'preview',
      versionId: `frame-version-${index}`,
      expiresAt: '2026-12-24T00:00:00.000Z',
    },
  }
}

export function bindingOf(kind: 'layouts' | 'reference' = 'layouts') {
  return {
    animationSnapshotId: 'ans_snapshot_1',
    animationSnapshotDigest: 'a'.repeat(64),
    animationTitle: '审批动画标题',
    proposalId: kind === 'layouts' ? 'prp_layout_1' : 'prp_reference_1',
    proposalRevision: 1,
    proposalBindingKey: 'b'.repeat(64),
    proposalTitle: kind === 'layouts' ? '索引看板风格提案' : '参考片节奏提案',
    proposalKind: kind,
    proposalLayoutKey: kind === 'layouts' ? 'index-board' : 'stage-dark',
    analysisId: kind === 'layouts' ? null : 'ana_reference_1',
    referenceInterval: kind === 'layouts' ? null : { startSeconds: 0.5, endSeconds: 2 },
    referenceSource:
      kind === 'layouts'
        ? null
        : {
            assetId: 'asset-reference-1',
            versionId: 'asset-version-1',
            fileName: 'reference.mp4',
            sha256: 'c'.repeat(64),
            durationSeconds: '3/1',
          },
  }
}

export function artifactOf(mode: 'sample' | 'final') {
  const final = mode === 'final'
  return {
    renderId: final ? 'anr_final_1' : 'anr_sample_1',
    outputVersionId: final ? 'asset-final-version' : 'asset-sample-version',
    outputSha256: final ? 'd'.repeat(64) : 'e'.repeat(64),
    outputBytes: 2048,
    fileName: `${mode}.mp4`,
    width: 160,
    height: 90,
    fps: 2,
    frames: 2,
    durationSeconds: 1,
    verification: { ok: true, passed: 17, total: 17, failures: [] },
    snapshotDigest: 'a'.repeat(64),
    screenshotSnapshotDigest: 'f'.repeat(64),
    flowVersion: final ? 2 : 1,
    actorUserId: 'user-1',
    createdAt: '2026-12-24T00:00:00.000Z',
    approvalId: final ? 'eap_sample_1' : null,
    approvedByUserId: final ? 'user-1' : null,
    playback: {
      url: `http://127.0.0.1:9999/${mode}.mp4`,
      method: 'GET',
      purpose: 'playback',
      versionId: final ? 'asset-final-version' : 'asset-sample-version',
      expiresAt: '2026-12-24T00:00:00.000Z',
    },
  }
}

export function detailOf(mode: 'layouts' | 'reference' = 'layouts'): EditApprovalDetail {
  const reference = mode === 'reference'
  return {
    editId: 'eda_edit_1',
    title: reference ? '参考片节奏提案' : '索引看板风格提案',
    stage: 'screenshots',
    version: 1,
    screenshotMode: mode,
    animationSnapshotId: 'ans_snapshot_1',
    animationSnapshotDigest: 'a'.repeat(64),
    animationTitle: '审批动画标题',
    proposalId: reference ? 'prp_reference_1' : 'prp_layout_1',
    proposalRevision: 1,
    proposalBindingKey: 'b'.repeat(64),
    proposalTitle: reference ? '参考片节奏提案' : '索引看板风格提案',
    sampleOutputSha256: null,
    finalOutputSha256: null,
    finalRenderId: null,
    binding: bindingOf(mode),
    timeline: { width: 160, height: 90, fps: 2, frames: 2, durationSeconds: 1 },
    sampleRange: { startSeconds: 0, endSeconds: 1, startFrame: 0, endFrame: 1 },
    candidates: reference
      ? [frameCandidateOf(0), frameCandidateOf(1), frameCandidateOf(2)]
      : [
          layoutCandidateOf('A', 'atlas-route'),
          layoutCandidateOf('B', 'index-board'),
          layoutCandidateOf('C', 'stage-dark'),
        ],
    referenceFrames: reference
      ? [frameCandidateOf(0), frameCandidateOf(1), frameCandidateOf(2), frameCandidateOf(3)]
      : [],
    referenceFrameCount: reference ? 4 : 0,
    layoutRound: 0,
    seenCount: reference ? 1 : 3,
    screenshotSnapshot: null,
    approvals: [],
    sample: null,
    final: null,
    events: [
      {
        eventId: 'ede_event_1',
        flowVersion: 1,
        stage: 'flow',
        action: 'create',
        outcome: 'recorded',
        actorUserId: 'user-1',
        reason: null,
        snapshotDigest: null,
        sampleRenderId: null,
        finalRenderId: null,
        detail: {},
        createdAt: '2026-12-24T00:00:00.000Z',
      },
    ],
    createdAt: '2026-12-24T00:00:00.000Z',
    updatedAt: '2026-12-24T00:00:00.000Z',
    createdByUserId: 'user-1',
    updatedByUserId: 'user-1',
  }
}

export function summaryOf(detail: EditApprovalDetail = detailOf()): EditApprovalSummary {
  return {
    editId: detail.editId,
    title: detail.title,
    stage: detail.stage,
    version: detail.version,
    screenshotMode: detail.screenshotMode,
    animationSnapshotId: detail.animationSnapshotId,
    animationSnapshotDigest: detail.animationSnapshotDigest,
    animationTitle: detail.animationTitle,
    proposalId: detail.proposalId,
    proposalRevision: detail.proposalRevision,
    proposalBindingKey: detail.proposalBindingKey,
    proposalTitle: detail.proposalTitle,
    sampleOutputSha256: detail.sampleOutputSha256,
    finalOutputSha256: detail.finalOutputSha256,
    finalRenderId: detail.finalRenderId,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
    createdByUserId: detail.createdByUserId,
    updatedByUserId: detail.updatedByUserId,
  }
}

export function optionsOf(): EditApprovalOptions {
  return {
    snapshots: [
      {
        animationSnapshotId: 'ans_snapshot_1',
        title: '审批动画标题',
        snapshotDigest: 'a'.repeat(64),
        timeline: { width: 160, height: 90, fps: 2, frames: 2, durationSeconds: 1 },
        createdAt: '2026-12-24T00:00:00.000Z',
      },
    ],
    proposals: [
      {
        proposalId: 'prp_layout_1',
        title: '索引看板风格提案',
        kind: 'layouts',
        revision: 1,
        layoutKey: 'index-board',
        bindingKey: 'b'.repeat(64),
        analysisId: null,
        matchesCurrentSource: true,
        isActive: true,
        createdAt: '2026-12-24T00:00:00.000Z',
      },
    ],
    state: { kind: 'no-reference', bindingKey: 'b'.repeat(64), activeProposalId: 'prp_layout_1' },
  }
}
