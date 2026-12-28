import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ProbeResultV3 } from '../src/mp-003-contract.ts'
import { parsePreviewSeconds } from '../src/mp-003-preview.ts'
import { formatRational, compareRational } from '../src/remake-rational.ts'
import {
  applyContentEdit,
  parseModelProposalOutput,
  parseProposalContent,
} from '../src/reference-proposals/content.ts'
import { ReferenceError } from '../src/reference-proposals/errors.ts'
import {
  parseAnalysisBody,
  parseEditBody,
  parseLayoutBody,
  parseProposalBody,
} from '../src/reference-proposals/input.ts'
import {
  FRAME_FRACTIONS,
  NO_REFERENCE_BINDING,
  bindingKeyOf,
  checkIntervalAgainstDuration,
  matchesStoredInterval,
  planFrames,
  planReferenceAnalysis,
  precheckInterval,
  validateFrameTiming,
} from '../src/reference-proposals/interval.ts'
import {
  LAYOUT_KEYS,
  LAYOUT_OPTIONS,
  STYLE_PROPOSAL_SCHEMA,
  defaultLayoutContent,
  layoutOptionsView,
} from '../src/reference-proposals/layouts.ts'
import {
  modelIdempotencyKey,
  proposalMatchesState,
  proposalReplayConflicts,
  syntheticState,
} from '../src/reference-proposals/policy.ts'
import { referenceAnalysisRecord, referenceAnalysisRow } from '../src/reference-proposals/records.ts'
import type { ProposalContent, ProposalRecord, ReferenceSource } from '../src/reference-proposals/types.ts'

const PROBE: ProbeResultV3 = {
  assetVersionId: 'av-ref-1',
  sourceObjectVersion: 'av-ref-1',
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
  hasAudio: false,
  videoCodec: 'h264',
  formatName: 'mp4',
}

const SOURCE: ReferenceSource = {
  assetId: 'ast-ref',
  versionId: 'av-ref-1',
  objectVersion: 'av-ref-1',
  sha256: 'a'.repeat(64),
  byteSize: 72,
  contentType: 'video/mp4',
  fileName: 'ref.mp4',
  name: '参考片',
  durationSeconds: '3',
}

function intervalError(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof ReferenceError)
    return error.code
  }
  assert.fail('应抛出参考片错误')
}

test('分析区间预检拒绝负值、倒置和过短区间', () => {
  assert.equal(precheckInterval(0.5, 1)?.code, undefined)
  assert.equal(precheckInterval(-0.1, 1)?.code, 'CY_REFERENCE_INTERVAL_INVALID')
  assert.equal(precheckInterval(1, 1)?.code, 'CY_REFERENCE_INTERVAL_INVALID')
  assert.equal(precheckInterval(0, 0.34)?.code, 'CY_REFERENCE_INTERVAL_TOO_SHORT')
  assert.equal(precheckInterval(0, 0.35), undefined)
  assert.equal(precheckInterval(1.1, 1.45), undefined)
  assert.equal(precheckInterval(1.1, 1.449999)?.code, 'CY_REFERENCE_INTERVAL_TOO_SHORT')
})

test('探测时长核对拒绝越界和过短区间并放行合法区间', () => {
  assert.equal(checkIntervalAgainstDuration(PROBE, { startSeconds: 0.5, endSeconds: 2 }), undefined)
  assert.equal(checkIntervalAgainstDuration(PROBE, { startSeconds: 1, endSeconds: 3 }), undefined)
  assert.equal(checkIntervalAgainstDuration(PROBE, { startSeconds: 2.5, endSeconds: 3.01 }), undefined)
  assert.equal(checkIntervalAgainstDuration(PROBE, { startSeconds: 2.5, endSeconds: 3.04 }), undefined)
  assert.equal(
    checkIntervalAgainstDuration(PROBE, { startSeconds: 2.5, endSeconds: 3.040001 })?.code,
    'CY_REFERENCE_INTERVAL_OUT_OF_RANGE',
  )
  assert.equal(
    checkIntervalAgainstDuration(PROBE, { startSeconds: 2.8, endSeconds: 3 })?.code,
    'CY_REFERENCE_INTERVAL_TOO_SHORT',
  )
  assert.equal(
    checkIntervalAgainstDuration(PROBE, { startSeconds: -1, endSeconds: 1 })?.code,
    'CY_REFERENCE_INTERVAL_INVALID',
  )
})

// CY·Studio 1.3.0 engine.py reference_info 先检查请求长度，再截断终点并限制取帧位置。
test('片尾容差不改变实际片长，350 毫秒请求按截断后的区间取帧', () => {
  const interval = { startSeconds: 2.69, endSeconds: 3.04 }
  assert.deepEqual(
    planFrames(PROBE, interval).map((plan) => plan.requestedSeconds),
    ['3409/1250', '13977/5000', '719/250', '29/10'],
  )
  assert.equal(
    intervalError(() => planFrames(PROBE, { startSeconds: 0, endSeconds: 3.040001 })),
    'CY_REFERENCE_INTERVAL_OUT_OF_RANGE',
  )
})

test('末帧限位使用展示时长，非零首 PTS 下按实际帧覆盖校验', () => {
  const probe = { ...PROBE, firstPts: 50 }
  const last = planFrames(probe, { startSeconds: 2.6, endSeconds: 3 })[3]!
  assert.equal(last.requestedSeconds, '29/10')
  assert.equal(last.pointSeconds, '72/25')
  const actual = { pts: 122, timeBaseNumerator: 1, timeBaseDenominator: 25 }
  const span = { index: 72, firstPts: 50, endPts: 123 }
  assert.equal(validateFrameTiming(probe, last, actual, span), undefined)
  assert.equal(
    validateFrameTiming(probe, last, { ...actual, pts: 123 }, { ...span, endPts: 124 }),
    'actual_after_requested',
  )
  assert.equal(
    validateFrameTiming(probe, last, { ...actual, pts: 121 }, { ...span, endPts: 122 }),
    'actual_frame_not_covering_point',
  )
})

test('截断后的区间和绑定键与直接选到片尾一致，重开分数时长不丢精度', () => {
  const probe = { ...PROBE, durationPts: 100, timeBaseDenominator: 30, frameRateNumerator: 30 }
  const source = { ...SOURCE, durationSeconds: '10/3' }
  const selected = { startSeconds: 0, endSeconds: 10 / 3 }
  const { interval, plans } = planReferenceAnalysis(probe, { startSeconds: 0, endSeconds: 3.36 })
  assert.deepEqual(interval, selected)
  assert.equal(bindingKeyOf(source, interval), bindingKeyOf(source, selected))
  assert.deepEqual(
    plans.map((plan) => plan.requestedSeconds),
    ['2/5', '17/15', '2', '41/15'],
  )
  assert.deepEqual(planFrames(probe, interval), plans)
})

test('分析记录写入再读后原请求可重放，变更区间或超容差不能命中', () => {
  const request = { startSeconds: 2.69, endSeconds: 3.04 }
  const { interval } = planReferenceAnalysis(PROBE, request)
  const row = referenceAnalysisRow({
    id: 'analysis',
    scope: { workspaceId: 'w', ownerNamespace: 'n', workbench: 'cy', projectId: 'p' },
    requestKey: 'tail',
    bindingKey: bindingKeyOf(SOURCE, interval),
    source: SOURCE,
    interval,
    probe: PROBE,
    frames: [],
    createdByUserId: 'editor',
    createdAt: '2026-01-01T00:00:00Z',
  })
  const saved = referenceAnalysisRecord(row)
  assert.deepEqual(saved.interval, { startSeconds: 2.69, endSeconds: 3 })
  assert.equal(saved.bindingKey, bindingKeyOf(saved.source, saved.interval))
  assert.ok(matchesStoredInterval(saved.probe, saved.interval, request))
  assert.equal(matchesStoredInterval(saved.probe, saved.interval, { ...request, startSeconds: 2.6 }), false)
  assert.equal(matchesStoredInterval(saved.probe, saved.interval, { ...request, endSeconds: 3.041 }), false)
})

test('关键帧计划为四个分数点且都落在区间内并保持顺序', () => {
  assert.deepEqual(FRAME_FRACTIONS, [0.12, 0.34, 0.6, 0.82])
  const interval = { startSeconds: 0.5, endSeconds: 2 }
  const plans = planFrames(PROBE, interval)
  assert.equal(plans.length, 4)
  assert.deepEqual(
    plans.map((plan) => plan.index),
    [0, 1, 2, 3],
  )
  assert.deepEqual(
    plans.map((plan) => plan.fraction),
    [0.12, 0.34, 0.6, 0.82],
  )
  const start = parsePreviewSeconds('0.5')!
  const end = parsePreviewSeconds('2')!
  let previous = start
  for (const plan of plans) {
    const point = parsePreviewSeconds(plan.pointSeconds)
    assert.ok(point, '关键帧时间点应为精确有理数')
    assert.ok(compareRational(point, start) >= 0)
    assert.ok(compareRational(point, end) < 0)
    assert.ok(compareRational(point, previous) > 0, '关键帧时间点应严格递增')
    assert.equal(plan.selection.strategy, 'timestamp')
    previous = point
  }
  const requested = parsePreviewSeconds(plans[1]!.requestedSeconds)!
  assert.equal(compareRational(requested, parsePreviewSeconds('1.01')!), 0)
  assert.equal(planFrames(PROBE, { startSeconds: 0, endSeconds: 1.5 }).length, 4)
})

test('绑定键随来源版本和区间变化且无参考绑定键独立', () => {
  const interval = { startSeconds: 0.5, endSeconds: 2 }
  const first = bindingKeyOf(SOURCE, interval)
  assert.match(first, /^[a-f0-9]{64}$/u)
  assert.equal(first, bindingKeyOf({ ...SOURCE }, { ...interval }))
  assert.notEqual(
    first,
    bindingKeyOf({ ...SOURCE, versionId: 'av-ref-2', objectVersion: 'av-ref-2' }, interval),
  )
  assert.notEqual(first, bindingKeyOf({ ...SOURCE, sha256: 'b'.repeat(64) }, interval))
  assert.notEqual(first, bindingKeyOf(SOURCE, { startSeconds: 0.5, endSeconds: 1.9 }))
  assert.match(NO_REFERENCE_BINDING, /^[a-f0-9]{64}$/u)
  assert.notEqual(first, NO_REFERENCE_BINDING)
})

test('无参考时提供三套互异排版且默认内容通过校验', () => {
  assert.equal(LAYOUT_OPTIONS.length, 3)
  assert.equal(new Set(LAYOUT_KEYS).size, 3)
  assert.deepEqual(LAYOUT_KEYS, ['atlas-route', 'index-board', 'stage-dark'])
  const views = layoutOptionsView()
  assert.equal(views.length, 3)
  for (const option of LAYOUT_OPTIONS) {
    const content = defaultLayoutContent(option)
    assert.equal(content.layoutKey, option.key)
    assert.deepEqual(content.citations, [])
    assert.deepEqual(parseProposalContent(content, 'layouts', 0), content)
    assert.ok(option.family.length > 0 && option.description.length > 0)
  }
  assert.equal(STYLE_PROPOSAL_SCHEMA.properties.citations.minItems, 1)
})

test('请求体解析严格限制字段和类型', () => {
  assert.ok(parseAnalysisBody({ assetId: 'ast-1', versionId: 'av-1', startSeconds: 0, endSeconds: 1 }))
  assert.equal(
    parseAnalysisBody({ assetId: 'ast-1', versionId: 'av-1', startSeconds: 0, endSeconds: 1, extra: 1 }),
    undefined,
  )
  assert.equal(
    parseAnalysisBody({ assetId: 'ast-1', versionId: 'av-1', startSeconds: Number.NaN, endSeconds: 1 }),
    undefined,
  )
  assert.deepEqual(parseProposalBody({ profileKey: 'style-default' }), {
    profileKey: 'style-default',
    parameters: {},
  })
  assert.equal(parseProposalBody({ profileKey: 'style default' }), undefined)
  assert.equal(parseProposalBody({ profileKey: 'style-default', parameters: [] }), undefined)
  assert.deepEqual(parseLayoutBody(undefined), { layoutKey: 'atlas-route' })
  assert.deepEqual(parseLayoutBody({ layoutKey: 'stage-dark', requestKey: 'req-1' }), {
    layoutKey: 'stage-dark',
    requestKey: 'req-1',
  })
  assert.equal(parseLayoutBody({ layoutKey: 'unknown' }), undefined)
  assert.deepEqual(parseEditBody({ expectedRevision: 1, changes: { title: '标题' } }), {
    expectedRevision: 1,
    changes: { title: '标题' },
  })
  assert.equal(parseEditBody({ expectedRevision: 0, changes: { title: '标题' } }), undefined)
  assert.equal(parseEditBody({ expectedRevision: 1, changes: {} }), undefined)
  assert.equal(parseEditBody({ expectedRevision: 1, changes: { unknown: 'x' } }), undefined)
})

test('提案编辑校验配色、引用范围和排版约束', () => {
  const base = defaultLayoutContent(LAYOUT_OPTIONS[1]!)
  const edited = applyContentEdit(base, { title: '新标题', palette: ['#000000', '#ffffff'] }, 'layouts', 0)
  assert.equal(edited?.title, '新标题')
  assert.deepEqual(edited?.palette, ['#000000', '#ffffff'])
  assert.equal(
    applyContentEdit(base, { citations: [{ frameIndex: 0, note: '无参考不能引用' }] }, 'layouts', 0),
    undefined,
  )
  assert.equal(applyContentEdit(base, { palette: ['#000000', '#000000'] }, 'layouts', 0), undefined)
  assert.equal(applyContentEdit(base, { layoutKey: 'unknown' }, 'layouts', 0), undefined)
  const reference: ProposalContent = {
    ...base,
    citations: [{ frameIndex: 0, note: '首帧' }],
  }
  assert.ok(parseProposalContent(reference, 'reference', 4))
  assert.equal(
    applyContentEdit(reference, { citations: [{ frameIndex: 4, note: '越界' }] }, 'reference', 4),
    undefined,
  )
  assert.equal(
    applyContentEdit(
      reference,
      {
        citations: [
          { frameIndex: 1, note: '一' },
          { frameIndex: 1, note: '二' },
        ],
      },
      'reference',
      4,
    ),
    undefined,
  )
  assert.equal(applyContentEdit(reference, { citations: [] }, 'reference', 4), undefined)
})

test('模型结构化输出和文本 JSON 都可解析且非法结构被拒绝', () => {
  const content = {
    ...defaultLayoutContent(LAYOUT_OPTIONS[2]!),
    citations: [{ frameIndex: 0, note: '首帧' }],
  }
  assert.equal(parseModelProposalOutput({ structured: { ...content, frame: 0 } }, 4)?.frame, 0)
  assert.deepEqual(parseModelProposalOutput({ structured: { ...content, frame: -1 } }, 4), content)
  assert.deepEqual(parseModelProposalOutput({ structured: content }, 4), content)
  assert.deepEqual(parseModelProposalOutput({ text: JSON.stringify(content) }, 4), content)
  assert.equal(parseModelProposalOutput({ text: 'not-json' }, 4), undefined)
  assert.equal(parseModelProposalOutput({ structured: { ...content, citations: [] } }, 4), undefined)
  assert.equal(parseModelProposalOutput(null, 4), undefined)
})

test('幂等重放冲突检测覆盖参数和排版类型', () => {
  const content = defaultLayoutContent(LAYOUT_OPTIONS[0]!)
  const proposal: ProposalRecord = {
    id: 'cyref-prop-1',
    scope: { workspaceId: 'w', ownerNamespace: 'n', workbench: 'cy', projectId: 'p' },
    kind: 'reference',
    analysisId: 'cyref-ana-1',
    bindingKey: 'c'.repeat(64),
    requestKey: 'req-1',
    source: { kind: 'no-reference' },
    profileKey: 'style-default',
    invocation: {
      status: 'succeeded',
      invocationId: 'inv-1',
      purpose: 'style.propose',
      profileKey: 'style-default',
      configVersion: 1,
      provider: 'http',
      modelId: 'vendor-l-style-proposal-v1',
      parameters: { tone: 'clean', level: 1 },
      inputDigest: 'd'.repeat(64),
      providerRequestId: null,
      usage: null,
      error: null,
      replayed: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      completedAt: '2026-01-01T00:00:00.000Z',
    },
    content,
    originalContent: content,
    history: [],
    revision: 1,
    editedByUserId: null,
    createdByUserId: 'user-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
  const expected = {
    kind: 'reference' as const,
    analysisId: 'cyref-ana-1',
    profileKey: 'style-default',
    parameters: { level: 1, tone: 'clean' },
  }
  assert.equal(proposalReplayConflicts(proposal, expected), false)
  assert.equal(proposalReplayConflicts(proposal, { ...expected, parameters: { tone: 'warm' } }), true)
  assert.equal(proposalReplayConflicts(proposal, { ...expected, profileKey: 'other' }), true)
  assert.equal(proposalReplayConflicts(proposal, { ...expected, kind: 'layouts' }), true)
  const state = syntheticState(proposal.scope)
  assert.equal(proposalMatchesState(proposal, state), false)
  assert.equal(
    proposalMatchesState({ ...proposal, kind: 'layouts', bindingKey: NO_REFERENCE_BINDING }, state),
    true,
  )
})

test('模型幂等键对范围和请求键稳定且符合网关格式', () => {
  const scope = { workspaceId: 'w', ownerNamespace: 'n', workbench: 'cy' as const, projectId: 'p' }
  const first = modelIdempotencyKey(scope, 'request-1')
  assert.match(first, /^cyref-[a-f0-9]{56}$/u)
  assert.equal(first, modelIdempotencyKey({ ...scope }, 'request-1'))
  assert.notEqual(first, modelIdempotencyKey(scope, 'request-2'))
  assert.notEqual(first, modelIdempotencyKey({ ...scope, projectId: 'p2' }, 'request-1'))
  assert.equal(
    intervalError(() => planFrames(PROBE, { startSeconds: 2.99, endSeconds: 3.5 })),
    'CY_REFERENCE_INTERVAL_OUT_OF_RANGE',
  )
  assert.equal(formatRational({ n: 17n, d: 25n }), '17/25')
})
