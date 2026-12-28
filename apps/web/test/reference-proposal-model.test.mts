import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  citationFrameLabel,
  contentMotionNotesText,
  contentPaletteText,
  editableCitationsText,
  layoutNameOf,
  parseReferenceAnalysisEnvelope,
  parseReferenceOverviewEnvelope,
  parseReferenceProposalEnvelope,
  proposalKindLabel,
  proposalSourceSummary,
  referenceAssetKey,
  referenceSecondsLabel,
  shortReferenceDigest,
  videoAssetOptions,
} from '../lib/reference-proposal-model.ts'

function frameOf(index: number): Record<string, unknown> {
  return {
    index,
    fraction: [0.12, 0.34, 0.6, 0.82][index],
    requestedSeconds: `${index + 1}/2`,
    pointSeconds: `${index + 1}/3`,
    actualSeconds: `${17 + index}/25`,
    versionId: `frame-version-${index}`,
    fileName: `reference-keyframe-${index + 1}.jpg`,
    output: {
      sha256: `sha-${index}`,
      byteSize: 96,
      contentType: 'image/jpeg',
      width: 640,
      height: 360,
    },
    playback: {
      url: `http://127.0.0.1/${index}`,
      method: 'GET',
      purpose: 'preview',
      versionId: `frame-version-${index}`,
      expiresAt: '2026-12-24T00:00:00.000Z',
    },
  }
}

function sourceOf(): Record<string, unknown> {
  return {
    assetId: 'asset-1',
    versionId: 'version-1',
    objectVersion: 'version-1',
    sha256: 'source-sha',
    byteSize: 720,
    contentType: 'video/mp4',
    fileName: 'reference.mp4',
    name: '合成参考片',
    durationSeconds: '3/1',
  }
}

function contentOf(): Record<string, unknown> {
  return {
    title: '参考片节奏提案',
    summary: '从参考片提取节奏与配色。',
    layoutKey: 'stage-dark',
    palette: ['#121417', '#f2efe9'],
    typography: '大字号标题',
    motionNotes: ['主体缓慢推近'],
    citations: [{ frameIndex: 0, note: '开场构图' }],
  }
}

function invocationOf(): Record<string, unknown> {
  return {
    status: 'succeeded',
    invocationId: 'inv-1',
    purpose: 'style.propose',
    profileKey: 'style-default',
    configVersion: 1,
    provider: 'http',
    modelId: 'vendor-l-style-proposal-v1',
    parameters: { tone: 'clean' },
    inputDigest: 'a'.repeat(64),
    providerRequestId: 'req-1',
    usage: null,
    error: null,
    replayed: false,
    createdAt: '2026-12-24T00:00:00.000Z',
    updatedAt: '2026-12-24T00:00:01.000Z',
    completedAt: '2026-12-24T00:00:02.000Z',
  }
}

function proposalOf(): Record<string, unknown> {
  const frames = [frameOf(0), frameOf(1)]
  return {
    proposalId: 'proposal-1',
    kind: 'reference',
    analysisId: 'analysis-1',
    requestKey: 'prop-1',
    profileKey: 'style-default',
    source: {
      kind: 'reference',
      analysisId: 'analysis-1',
      source: sourceOf(),
      interval: { startSeconds: 0.5, endSeconds: 2 },
      frames,
    },
    invocation: invocationOf(),
    content: contentOf(),
    originalContent: contentOf(),
    history: [
      { revision: 1, content: contentOf(), editedByUserId: 'user-1', editedAt: '2026-12-24T00:00:02.000Z' },
    ],
    revision: 1,
    editedByUserId: null,
    createdByUserId: 'user-1',
    createdAt: '2026-12-24T00:00:02.000Z',
    updatedAt: '2026-12-24T00:00:02.000Z',
    matchesCurrentSource: true,
    isActive: false,
  }
}

function analysisSummaryOf(): Record<string, unknown> {
  return {
    analysisId: 'analysis-1',
    source: sourceOf(),
    interval: { startSeconds: 0.5, endSeconds: 2 },
    frameCount: 4,
    matchesCurrentSource: true,
  }
}

function overviewOf(): Record<string, unknown> {
  return {
    state: { kind: 'reference', bindingKey: 'binding-1', activeProposalId: null, detail: {} },
    layouts: [
      {
        key: 'atlas-route',
        name: '路线图谱',
        family: 'timeline-map',
        description: '路线',
        palette: ['#111111', '#eeeeee'],
        typography: '无衬线',
        motionNotes: ['沿路线推进'],
      },
    ],
    analyses: [analysisSummaryOf()],
    proposals: [proposalOf()],
  }
}

test('视频素材过滤只保留含当前版本的视频并生成稳定键', () => {
  const options = videoAssetOptions([
    {
      id: 'video-1',
      name: '参考片',
      currentVersion: {
        versionId: 'v1',
        fileName: 'a.mp4',
        contentType: 'video/mp4',
        byteSize: 1,
        sha256: 's',
      },
    },
    {
      id: 'image-1',
      name: '图片',
      currentVersion: {
        versionId: 'v2',
        fileName: 'a.png',
        contentType: 'image/png',
        byteSize: 1,
        sha256: 's',
      },
    },
    { id: 'empty', name: '无版本', currentVersion: null },
  ])
  assert.equal(options.length, 1)
  assert.equal(options[0]?.fileName, 'a.mp4')
  assert.equal(referenceAssetKey(options[0]!), 'video-1:v1')
  assert.equal(options[0]?.contentType, 'video/mp4')
})

test('概览、分析与风格提案响应解析通过并保留追溯字段', () => {
  const overview = parseReferenceOverviewEnvelope({ overview: overviewOf() })
  assert.ok(overview)
  assert.equal(overview.state.kind, 'reference')
  const layout = overview.layouts[0]
  assert.ok(layout)
  assert.equal(layout.name, '路线图谱')
  const summary = overview.analyses[0]
  assert.ok(summary)
  assert.equal(summary.frameCount, 4)
  const proposal = overview.proposals[0]
  assert.ok(proposal)
  assert.equal(proposal.kind, 'reference')
  assert.equal(proposal.invocation.provider, 'http')
  assert.equal(proposal.invocation.configVersion, 1)
  assert.equal(proposal.invocation.parameters.tone, 'clean')
  const citation = proposal.content.citations[0]
  assert.ok(citation)
  assert.equal(citation.frameIndex, 0)
  assert.equal(proposal.source.kind, 'reference')
  const analysis = parseReferenceAnalysisEnvelope({
    analysis: { ...analysisSummaryOf(), frames: [frameOf(0), frameOf(1), frameOf(2), frameOf(3)] },
  })
  assert.ok(analysis)
  assert.equal(analysis.frames.length, 4)
  const firstFrame = analysis.frames[0]
  assert.ok(firstFrame)
  const playback = firstFrame.playback
  assert.ok(playback)
  assert.equal(playback.purpose, 'preview')
  const stored = parseReferenceProposalEnvelope({ proposal: proposalOf() })
  assert.ok(stored)
  assert.equal(stored.profileKey, 'style-default')
})

test('非法响应缺少必要字段时拒绝解析', () => {
  assert.equal(parseReferenceOverviewEnvelope(null), undefined)
  assert.equal(parseReferenceOverviewEnvelope({ overview: { state: {}, layouts: [] } }), undefined)
  const broken = proposalOf()
  ;(broken.content as Record<string, unknown>).palette = 'bad'
  assert.equal(parseReferenceProposalEnvelope({ proposal: broken }), undefined)
  const badFrame = frameOf(0)
  delete badFrame.playback
  const analysis = parseReferenceAnalysisEnvelope({
    analysis: { ...analysisSummaryOf(), frames: [badFrame] },
  })
  // 播放授权可缺省（不伪造播放地址），但输出字段必须完整。
  assert.equal(analysis?.frames[0]?.playback, undefined)
  const badOutput = frameOf(0)
  delete (badOutput.output as Record<string, unknown>).sha256
  assert.equal(
    parseReferenceAnalysisEnvelope({ analysis: { ...analysisSummaryOf(), frames: [badOutput] } }),
    undefined,
  )
})

test('展示格式处理秒数、排版名、摘要与引用文本', () => {
  assert.equal(referenceSecondsLabel('17/25'), '0.68 秒')
  assert.equal(referenceSecondsLabel('3/1'), '3.00 秒')
  assert.equal(referenceSecondsLabel('bad'), 'bad 秒')
  assert.equal(layoutNameOf([], 'stage-dark'), 'stage-dark')
  assert.equal(shortReferenceDigest('abcdef0123456789'), 'abcdef012345…')
  assert.equal(shortReferenceDigest(null), '—')
  const proposal = parseReferenceProposalEnvelope({ proposal: proposalOf() })!
  assert.equal(proposalKindLabel(proposal.kind), '参考片提案')
  assert.equal(proposalKindLabel('layouts'), '排版提案')
  assert.match(proposalSourceSummary(proposal), /reference\.mp4 · 0\.5–2 秒/u)
  assert.equal(citationFrameLabel(proposal.source, 0), '帧 1 · 0.68 秒')
  assert.equal(contentPaletteText(proposal.content), '#121417, #f2efe9')
  assert.equal(contentMotionNotesText(proposal.content), '主体缓慢推近')
  assert.equal(editableCitationsText(proposal.content), '0: 开场构图')
})

test('CY-LAYOUT-FRAME 保留可选展示帧，兼容无帧历史并拒绝非整数', () => {
  const proposal = proposalOf()
  const content = proposal.content as Record<string, unknown>
  content.frame = 0
  const parsed = parseReferenceProposalEnvelope({ proposal })
  assert.equal(parsed?.content.frame, 0)
  assert.equal(parsed?.originalContent.frame, undefined)
  content.frame = 1.5
  assert.equal(parseReferenceProposalEnvelope({ proposal }), undefined)
})
