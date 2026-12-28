type Row = Record<string, unknown>

type EditApprovalSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const NO_REFERENCE_BINDING = '54124c1e67003dceb98b2dbb6d3d41170f08aaef00e42457f13f3fb22ccf26ad'
const SNAPSHOT_DIGEST = '3'.repeat(64)
const CANDIDATE_A = 'a'.repeat(64)
const CANDIDATE_B = 'b'.repeat(64)
const CANDIDATE_C = 'c'.repeat(64)

function scopeColumns(seed: EditApprovalSeed): Row {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
  }
}

function flowId(seed: EditApprovalSeed): string {
  return `project-edit-approval-${seed.label}-cy-flow-0`
}

function bindingJson(seed: EditApprovalSeed): Row {
  return {
    animationSnapshotId: `project-animation-${seed.label}-cy-0`,
    animationSnapshotDigest: SNAPSHOT_DIGEST,
    animationTitle: '合成动画标题',
    proposalId: `project-reference-${seed.label}-cy-proposal-0`,
    proposalRevision: 1,
    proposalBindingKey: NO_REFERENCE_BINDING,
    proposalTitle: '模块索引看板',
    proposalKind: 'layouts',
    proposalLayoutKey: 'index-board',
    analysisId: null,
    referenceInterval: null,
    referenceSource: null,
  }
}

const CANDIDATE_ROWS: Row[] = [
  {
    kind: 'layout',
    id: CANDIDATE_A,
    slot: 'A',
    layoutKey: 'atlas-route',
    name: '路线图谱',
    family: 'timeline-map',
    description: '合成路线图谱候选',
    palette: ['#20304a', '#f6f0e4', '#d9825b'],
    typography: '无衬线标题配等宽编号',
    motionNotes: ['沿路线连续推进'],
    variant: 0,
  },
  {
    kind: 'layout',
    id: CANDIDATE_B,
    slot: 'B',
    layoutKey: 'index-board',
    name: '索引看板',
    family: 'modular-grid',
    description: '合成索引看板候选',
    palette: ['#1f3a5f', '#eef3f7', '#e0a458'],
    typography: '紧凑无衬线正文配粗体分区标题',
    motionNotes: ['卡片依次入场'],
    variant: 0,
  },
  {
    kind: 'layout',
    id: CANDIDATE_C,
    slot: 'C',
    layoutKey: 'stage-dark',
    name: '暗场演示',
    family: 'spotlight-stage',
    description: '合成暗场演示候选',
    palette: ['#121417', '#f2efe9', '#7fb7be'],
    typography: '大字号标题配高对比副标题',
    motionNotes: ['主体缓慢推近'],
    variant: 0,
  },
]

function stateJson(seed: EditApprovalSeed): Row {
  return {
    formatVersion: 1,
    title: '模块索引看板',
    screenshotMode: 'layouts',
    binding: bindingJson(seed),
    timeline: { width: 320, height: 180, fps: 10, frames: 5, durationSeconds: 0.5 },
    sampleRange: { startSeconds: 0, endSeconds: 0.5, startFrame: 0, endFrame: 5 },
    layoutSeed: {
      layoutKey: 'index-board',
      title: '模块索引看板',
      palette: ['#1f3a5f', '#eef3f7', '#e0a458'],
      typography: '紧凑无衬线正文配粗体分区标题',
      motionNotes: ['卡片依次入场'],
    },
    referenceFrames: [],
    candidates: CANDIDATE_ROWS,
    seen: [CANDIDATE_A, CANDIDATE_B, CANDIDATE_C],
    layoutRound: 0,
    screenshotSnapshot: null,
    approvals: [],
    sample: null,
    final: null,
  }
}

function flowRow(seed: EditApprovalSeed): Row {
  return {
    id: flowId(seed),
    ...scopeColumns(seed),
    animationSnapshotId: `project-animation-${seed.label}-cy-0`,
    animationSnapshotDigest: SNAPSHOT_DIGEST,
    proposalId: `project-reference-${seed.label}-cy-proposal-0`,
    proposalRevision: 1,
    proposalBindingKey: NO_REFERENCE_BINDING,
    screenshotMode: 'layouts',
    stage: 'screenshots',
    version: 1,
    stateJson: stateJson(seed),
    removedAt: null,
    removedByUserId: null,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedByUserId: `user-${seed.label}`,
    updatedAt: CREATED_AT,
  }
}

function eventRow(seed: EditApprovalSeed): Row {
  return {
    id: `project-edit-approval-${seed.label}-cy-event-0`,
    ...scopeColumns(seed),
    flowId: flowId(seed),
    flowVersion: 1,
    stage: 'flow',
    action: 'create',
    outcome: 'recorded',
    actorUserId: `user-${seed.label}`,
    reason: null,
    snapshotDigest: null,
    sampleRenderId: null,
    finalRenderId: null,
    detailJson: { screenshotMode: 'layouts' },
    createdAt: CREATED_AT,
  }
}

function checkpointRow(seed: EditApprovalSeed): Row {
  return {
    id: `project-edit-approval-${seed.label}-cy-checkpoint-0`,
    ...scopeColumns(seed),
    flowId: flowId(seed),
    flowVersion: 1,
    stage: 'screenshots',
    targetStage: 'sample',
    selectionJson: { slot: 'B' },
    stateDigest: '7'.repeat(64),
    status: 'active',
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    consumedByUserId: null,
    consumedAt: null,
    consumedFlowVersion: null,
    resumeCount: 0,
    updatedAt: CREATED_AT,
  }
}

export function editApprovalFixtureRows(seed: EditApprovalSeed): {
  projectEditApprovalFlows: Row[]
  projectEditApprovalEvents: Row[]
  projectEditApprovalCheckpoints: Row[]
} {
  return {
    projectEditApprovalFlows: [flowRow(seed)],
    projectEditApprovalEvents: [eventRow(seed)],
    projectEditApprovalCheckpoints: [checkpointRow(seed)],
  }
}

export function editApprovalBatchRows(business: {
  projectEditApprovalFlows: Row[]
  projectEditApprovalEvents: Row[]
  projectEditApprovalCheckpoints: Row[]
}): Record<string, Row[]> {
  return {
    'business.project_edit_approval_flows': business.projectEditApprovalFlows,
    'business.project_edit_approval_events': business.projectEditApprovalEvents,
    'business.project_edit_approval_checkpoints': business.projectEditApprovalCheckpoints,
  }
}
