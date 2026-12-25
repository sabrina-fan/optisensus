type Row = Record<string, unknown>

type ReferenceSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const NO_REFERENCE_BINDING = '54124c1e67003dceb98b2dbb6d3d41170f08aaef00e42457f13f3fb22ccf26ad'
const SOURCE_SHA = '7'.repeat(64)
const FRAME_SHA = '8'.repeat(64)

function scopeColumns(seed: ReferenceSeed): Row {
  return {
    workspaceId: seed.workspaceId,
    ownerNamespace: seed.ownerNamespace('cy'),
    workbench: 'cy',
    projectId: `project-${seed.label}-cy`,
  }
}

function sourceJson(seed: ReferenceSeed): Row {
  return {
    assetId: `asset-${seed.label}-cy`,
    versionId: `av-${seed.label}-cy-1`,
    objectVersion: `av-${seed.label}-cy-1`,
    sha256: SOURCE_SHA,
    byteSize: 1024,
    contentType: 'video/mp4',
    fileName: 'reference.mp4',
    name: '合成参考片',
    durationSeconds: '3',
  }
}

function contentJson(): Row {
  return {
    title: '模块索引看板',
    summary: '以清晰分栏与索引卡片组织步骤内容，保持信息密度与阅读节奏。',
    layoutKey: 'index-board',
    palette: ['#101828', '#f4f7fb', '#2f6feb'],
    typography: '无衬线标题搭配等宽数据标注',
    motionNotes: ['卡片按阅读顺序依次显现', '关键数字使用短促强调'],
    citations: [],
  }
}

function analysisRow(seed: ReferenceSeed): Row {
  return {
    id: `project-reference-${seed.label}-cy-analysis-0`,
    ...scopeColumns(seed),
    requestKey: `fixture-reference-analysis-${seed.label}`,
    bindingKey: '9'.repeat(64),
    sourceJson: sourceJson(seed),
    intervalStart: 1,
    intervalEnd: 2.5,
    probeJson: {
      assetVersionId: `av-${seed.label}-cy-1`,
      sourceObjectVersion: `av-${seed.label}-cy-1`,
      width: 1280,
      height: 720,
      codedWidth: 1280,
      codedHeight: 720,
      rotation: 0,
      firstPts: 0,
      durationPts: 75,
      timeBaseNumerator: 1,
      timeBaseDenominator: 25,
      frameRateNumerator: 25,
      frameRateDenominator: 1,
      endConfirmed: true,
      hasAudio: true,
      videoCodec: 'h264',
      audioCodec: 'aac',
      formatName: 'mp4',
    },
    framesJson: [
      {
        index: 0,
        fraction: 0.12,
        requestedSeconds: '1.3',
        pointSeconds: '1.3',
        selection: {
          strategy: 'timestamp',
          point: { pts: 13, timeBaseNumerator: 1, timeBaseDenominator: 10 },
        },
        actual: { pts: 13, timeBaseNumerator: 1, timeBaseDenominator: 10 },
        actualSeconds: '1.3',
        output: {
          sha256: FRAME_SHA,
          byteSize: 512,
          contentType: 'image/jpeg',
          objectVersion: `av-reference-frame-${seed.label}-0`,
          sourceObjectVersion: `av-${seed.label}-cy-1`,
          width: 640,
          height: 360,
        },
        versionId: `av-reference-frame-${seed.label}-0`,
        fileName: 'reference-keyframe-1.jpg',
        executionId: `exec-reference-${seed.label}-0`,
      },
    ],
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
  }
}

function proposalRow(seed: ReferenceSeed): Row {
  const content = contentJson()
  return {
    id: `project-reference-${seed.label}-cy-proposal-0`,
    ...scopeColumns(seed),
    kind: 'layouts',
    analysisId: null,
    bindingKey: NO_REFERENCE_BINDING,
    requestKey: `fixture-reference-proposal-${seed.label}`,
    sourceJson: { kind: 'no-reference' },
    profileKey: null,
    modelInvocationJson: { status: 'not_invoked' },
    contentJson: content,
    originalContentJson: content,
    historyJson: [
      {
        revision: 1,
        content,
        editedByUserId: `user-${seed.label}`,
        editedAt: CREATED_AT,
      },
    ],
    revision: 1,
    editedByUserId: null,
    createdByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

function stateRow(seed: ReferenceSeed): Row {
  return {
    id: `project-reference-${seed.label}-cy-state-0`,
    ...scopeColumns(seed),
    kind: 'no-reference',
    bindingKey: NO_REFERENCE_BINDING,
    stateJson: {},
    activeProposalId: `project-reference-${seed.label}-cy-proposal-0`,
    updatedByUserId: `user-${seed.label}`,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
}

export function referenceFixtureRows(seed: ReferenceSeed): {
  projectReferenceAnalyses: Row[]
  projectStyleProposals: Row[]
  projectReferenceStates: Row[]
} {
  return {
    projectReferenceAnalyses: [analysisRow(seed)],
    projectStyleProposals: [proposalRow(seed)],
    projectReferenceStates: [stateRow(seed)],
  }
}

export function referenceBatchRows(business: {
  projectReferenceAnalyses: Row[]
  projectStyleProposals: Row[]
  projectReferenceStates: Row[]
}): Record<string, Row[]> {
  return {
    'business.project_reference_analyses': business.projectReferenceAnalyses,
    'business.project_style_proposals': business.projectStyleProposals,
    'business.project_reference_states': business.projectReferenceStates,
  }
}
