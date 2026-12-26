import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ManuscriptError } from '../src/manuscript/errors.ts'
import { roundHalfEven } from '../src/manuscript/numbers.ts'
import { buildInsertions, buildPlan, insertionAssetKey } from '../src/manuscript/plan.ts'
import { proofread } from '../src/manuscript/proofread.ts'
import { analyzePunctuation } from '../src/manuscript/punctuation.ts'
import { sequenceOpcodes, sequenceRatio } from '../src/manuscript/sequence.ts'
import { buildSnapshot, analyzeManuscript } from '../src/manuscript/snapshot.ts'
import {
  applyFinalCues,
  normalizeRecognizedCues,
  validateSource,
  validateSourceText,
  validateTimeline,
} from '../src/manuscript/source.ts'
import type {
  ManuscriptAssetRef,
  ManuscriptSourceInput,
  ManuscriptTimeline,
  RecognizeCue,
} from '../src/manuscript/types.ts'
import { detailOf, stateOf, summaryOf } from '../src/manuscript/views.ts'
import { manuscriptRecordOf } from '../src/manuscript/records.ts'

function expectManuscriptError(code: string, run: () => unknown): ManuscriptError {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof ManuscriptError, `应抛出 ManuscriptError，实际 ${String(error)}`)
    assert.equal(error.code, code)
    return error
  }
  assert.fail(`应抛出 ${code}`)
}

function imageAsset(assetId = 'ast_bars', versionId = 'av_bars_1'): ManuscriptAssetRef {
  return {
    assetId,
    versionId,
    name: '合成书页插图',
    kind: 'image',
    contentType: 'image/png',
    fileName: 'bars.png',
    sha256: 'a'.repeat(64),
    byteSize: 128,
  }
}

function timelineOf(frameCount = 150): ManuscriptTimeline {
  return { fps: 30, frameCount, durationSeconds: frameCount / 30 }
}

function cue(id: string, fromFrame: number, toFrame: number, text: string): RecognizeCue {
  return { id, fromFrame, toFrame, text }
}

function sourceOf(text: string, overrides: Partial<ManuscriptSourceInput> = {}): ManuscriptSourceInput {
  return {
    format: 'txt',
    fileName: '合成文案.txt',
    byteSize: Buffer.byteLength(text, 'utf8'),
    parsedBy: 'browser',
    text,
    ...overrides,
  }
}

test('自动匹配把公圆校正为公园并保留中文标点', () => {
  const cues = [cue('cue_1', 0, 45, '今天去公圆'), cue('cue_2', 45, 90, '看到一只猫')]
  const result = proofread(cues, '今天去公园，看到一只猫。')
  assert.equal(result.mode, 'aligned')
  assert.deepEqual(result.autoTexts, ['今天去公园，', '看到一只猫。'])
  assert.deepEqual(result.corrections, [
    { cueId: 'cue_1', before: '今天去公圆', after: '今天去公园，' },
    { cueId: 'cue_2', before: '看到一只猫', after: '看到一只猫。' },
  ])
  assert.ok(result.similarity >= 0.63)
})

test('匹配不足保留转写文本，无文案时保留转写', () => {
  const cues = [cue('cue_1', 0, 30, '今天去公园')]
  const mismatch = proofread(cues, '完全不同的内容呀呀呀呀呀')
  assert.equal(mismatch.mode, 'mismatch')
  assert.deepEqual(mismatch.autoTexts, ['今天去公园'])
  assert.deepEqual(mismatch.corrections, [])
  const transcribed = proofread(cues, '')
  assert.equal(transcribed.mode, 'transcribed')
  assert.deepEqual(transcribed.autoTexts, ['今天去公园'])
})

test('校对输出文案切片，不新增文案之外的文字', () => {
  const cues = [cue('cue_1', 0, 30, '今天去公园')]
  const result = proofread(cues, '今天去公园，看到一只猫。')
  assert.equal(result.mode, 'aligned')
  assert.equal(result.autoTexts[0], '今天去公园，')
  const short = proofread([cue('cue_1', 0, 30, '今天去公圆玩')], '今天去公园。')
  assert.equal(short.autoTexts[0], '今天去公园。')
  for (const text of result.autoTexts) {
    assert.ok('今天去公园，看到一只猫。'.includes(text))
  }
})

test('序列匹配与标准库行为一致', () => {
  assert.equal(sequenceRatio(['a', 'b', 'c'], ['a', 'b', 'c']), 1)
  assert.equal(sequenceRatio([], []), 1)
  assert.equal(sequenceRatio(['a'], ['b']), 0)
  const opcodes = sequenceOpcodes(['a', 'b', 'c'], ['a', 'x', 'c'])
  assert.deepEqual(opcodes, [
    ['equal', 0, 1, 0, 1],
    ['replace', 1, 2, 1, 2],
    ['equal', 2, 3, 2, 3],
  ])
  const longHeard = Array.from({ length: 400 }, () => 'x')
  const longTarget = [...longHeard, 'y']
  // The Python oracle extends an identical prefix even when all its symbols are frequent.
  assert.equal(sequenceRatio(longHeard, longTarget, true), 800 / 801)
  assert.equal(sequenceRatio(longHeard, longTarget, false), 800 / 801)
})

test('中文标点核对发现英文标点、未配对引号与括号', () => {
  const report = analyzePunctuation('今天去公园,看到一只猫。\n“今天开心\n（未闭合')
  assert.equal(report.clean, false)
  const kinds = report.issues.map((issue) => issue.kind)
  assert.ok(kinds.includes('ascii-punctuation'))
  assert.ok(kinds.includes('unpaired-quote'))
  assert.ok(kinds.includes('unpaired-bracket'))
  const comma = report.issues.find((issue) => issue.kind === 'ascii-punctuation')
  assert.equal(comma?.char, ',')
  assert.equal(comma?.suggestion, '，')
  assert.equal(comma?.index, 5)
  assert.equal(comma?.paragraphIndex, 0)
  const clean = analyzePunctuation('今天去公园，看到一只猫。')
  assert.equal(clean.clean, true)
  assert.deepEqual(clean.issues, [])
  const english = analyzePunctuation('Hello, world.')
  assert.equal(english.clean, true)
})

test('来源文案校验保留空行分隔的段落并拒绝超限', () => {
  const source = validateSource(sourceOf('  第一段文字\n\n第二段，文字\n  \n第三段  ', { byteSize: 64 }))
  assert.deepEqual(source.paragraphs, ['第一段文字', '第二段，文字', '第三段'])
  assert.equal(source.text, '第一段文字\n\n第二段，文字\n  \n第三段')
  assert.equal(source.charCount, Array.from(source.text).length)
  assert.equal(source.digest.length, 64)
  const empty = expectManuscriptError('MANUSCRIPT_FILE_SIZE_INVALID', () =>
    validateSource(sourceOf('文字', { byteSize: 0 })),
  )
  assert.equal(empty.message, '文案文件为空或超过 12 MB。')
  const hugeFile = expectManuscriptError('MANUSCRIPT_FILE_SIZE_INVALID', () =>
    validateSource(sourceOf('文字', { byteSize: 12_000_001 })),
  )
  assert.equal(hugeFile.message, '文案文件为空或超过 12 MB。')
  expectManuscriptError('MANUSCRIPT_TEXT_INVALID', () => validateSourceText('   '))
  expectManuscriptError('MANUSCRIPT_TEXT_INVALID', () => validateSourceText('文\u0000字'))
  expectManuscriptError('MANUSCRIPT_TEXT_INVALID', () => validateSourceText('字'.repeat(40_001)))
  assert.equal(validateSourceText('字'.repeat(40_000)).length, 40_000)
  expectManuscriptError('MANUSCRIPT_INVALID_INPUT', () => validateSource(sourceOf('文字', { format: 'pdf' })))
  expectManuscriptError('MANUSCRIPT_INVALID_INPUT', () =>
    validateSource(sourceOf('文字', { parsedBy: 'paste' })),
  )
  const pasted = validateSource(
    sourceOf('粘贴文字', { format: 'paste', parsedBy: 'paste', fileName: '粘贴文案' }),
  )
  assert.equal(pasted.format, 'paste')
})

test('字幕与人工修订校验编号、时间与文本', () => {
  const timeline = validateTimeline({ fps: 30, frameCount: 150 })
  const recognized = normalizeRecognizedCues(
    [
      { fromFrame: 0, toFrame: 45, text: ' 今天去公圆 ' },
      { id: 'cue_2', fromFrame: 45, toFrame: 90, text: '看到一只猫' },
    ],
    timeline,
  )
  assert.deepEqual(
    recognized.map((item) => item.id),
    ['cue_1', 'cue_2'],
  )
  assert.equal(recognized[0]?.text, '今天去公圆')
  const auto = ['今天去公园，', '看到一只猫。']
  const cues = applyFinalCues(recognized, auto, [{ id: 'cue_1', text: '今天去公园。' }])
  assert.equal(cues[0]?.text, '今天去公园。')
  assert.equal(cues[0]?.corrected, true)
  assert.equal(cues[0]?.edited, true)
  assert.equal(cues[1]?.edited, false)
  expectManuscriptError('MANUSCRIPT_CUE_INVALID', () =>
    normalizeRecognizedCues(
      [
        { id: 'cue_1', fromFrame: 0, toFrame: 30, text: '甲' },
        { id: 'cue_1', fromFrame: 30, toFrame: 60, text: '乙' },
      ],
      timeline,
    ),
  )
  expectManuscriptError('MANUSCRIPT_CUE_INVALID', () =>
    normalizeRecognizedCues([{ fromFrame: 0, toFrame: 151, text: '越界' }], timeline),
  )
  expectManuscriptError('MANUSCRIPT_CUE_INVALID', () =>
    normalizeRecognizedCues([{ fromFrame: 0, toFrame: 30, text: '带\n换行' }], timeline),
  )
  expectManuscriptError('MANUSCRIPT_CUE_INVALID', () =>
    applyFinalCues(recognized, auto, [{ id: 'cue_x', text: '未知' }]),
  )
  expectManuscriptError('MANUSCRIPT_TIMELINE_INVALID', () => validateTimeline({ fps: 30, frameCount: 0 }))
  expectManuscriptError('MANUSCRIPT_TIMELINE_INVALID', () => validateTimeline({ fps: 0, frameCount: 30 }))
})

test('30 fps 插图起点在 1 秒与 1.25 秒命中第 30、38 帧', () => {
  assert.equal(roundHalfEven(37.5), 38)
  assert.equal(roundHalfEven(4.5), 4)
  assert.equal(roundHalfEven(31.5), 32)
  const timeline = timelineOf(150)
  const assets = new Map([[insertionAssetKey('ast_bars', 'av_bars_1'), imageAsset()]])
  const oneSecond = buildInsertions(
    timeline,
    [{ assetId: 'ast_bars', versionId: 'av_bars_1', atSeconds: 1 }],
    assets,
  )
  assert.equal(oneSecond[0]?.startFrame, 30)
  assert.equal(oneSecond[0]?.endFrame, 127)
  assert.equal(oneSecond[0]?.label, '用户提供的截图')
  assert.equal(oneSecond[0]?.durationSeconds, 3.24)
  const planOne = buildPlan(timeline, oneSecond)
  assert.deepEqual(
    planOne.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['source', 0, 30],
      ['insertion', 30, 127],
      ['source', 127, 150],
    ],
  )
  const longTimeline = timelineOf(180)
  const later = buildInsertions(
    longTimeline,
    [{ assetId: 'ast_bars', versionId: 'av_bars_1', atSeconds: 1.25, label: '  第二张   书页  ' }],
    assets,
  )
  assert.equal(later[0]?.startFrame, 38)
  assert.equal(later[0]?.label, '第二张 书页')
  const planLater = buildPlan(longTimeline, later)
  assert.deepEqual(
    planLater.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['source', 0, 38],
      ['insertion', 38, 135],
      ['source', 135, 180],
    ],
  )
})

test('插图时长、片尾贴合与多图落点', () => {
  const timeline = timelineOf(150)
  const assets = new Map([
    [insertionAssetKey('ast_bars', 'av_bars_1'), imageAsset()],
    [insertionAssetKey('ast_cat', 'av_cat_1'), imageAsset('ast_cat', 'av_cat_1')],
  ])
  const multi = buildInsertions(
    timeline,
    [
      { assetId: 'ast_bars', versionId: 'av_bars_1', atSeconds: 1, durationSeconds: 2 },
      { assetId: 'ast_cat', versionId: 'av_cat_1', atSeconds: 4.5, durationSeconds: 2, label: '第二张截图' },
    ],
    assets,
  )
  assert.deepEqual(
    multi.map((item) => [item.startFrame, item.endFrame]),
    [
      [30, 90],
      [135, 150],
    ],
  )
  const nearEnd = buildInsertions(
    timelineOf(120),
    [{ assetId: 'ast_bars', versionId: 'av_bars_1', atSeconds: 3.5 }],
    assets,
  )
  assert.equal(nearEnd[0]?.startFrame, 105)
  assert.equal(nearEnd[0]?.endFrame, 120)
  const longTimeline = buildInsertions(
    timelineOf(180),
    [{ assetId: 'ast_cat', versionId: 'av_cat_1', atSeconds: 1.25, durationSeconds: 3 }],
    assets,
  )
  assert.equal(longTimeline[0]?.startFrame, 38)
  assert.equal(longTimeline[0]?.endFrame, 128)
})

test('插图定时、时长、说明、重叠与素材错误边界', () => {
  const timeline = timelineOf(150)
  const assets = new Map([
    [insertionAssetKey('ast_bars', 'av_bars_1'), imageAsset()],
    [insertionAssetKey('ast_cat', 'av_cat_1'), imageAsset('ast_cat', 'av_cat_1')],
  ])
  const exceeded = expectManuscriptError('MANUSCRIPT_INSERTION_TIME_EXCEEDED', () =>
    buildInsertions(timelineOf(120), [{ assetId: 'ast_bars', versionId: 'av_bars_1', atSeconds: 4 }], assets),
  )
  assert.equal(exceeded.message, '截图时间超过配音时长，请修改后再生成。')
  const invalidTime = expectManuscriptError('MANUSCRIPT_TIMING_INVALID', () =>
    buildInsertions(timeline, [{ assetId: 'ast_bars', versionId: 'av_bars_1', atSeconds: 1800 }], assets),
  )
  assert.equal(invalidTime.message, '截图时间无效。')
  const badDuration = expectManuscriptError('MANUSCRIPT_TIMING_INVALID', () =>
    buildInsertions(
      timeline,
      [{ assetId: 'ast_bars', versionId: 'av_bars_1', atSeconds: 1, durationSeconds: 0 }],
      assets,
    ),
  )
  assert.equal(badDuration.message, '插图时长无效。')
  const longLabel = expectManuscriptError('MANUSCRIPT_INSERTION_LABEL_INVALID', () =>
    buildInsertions(
      timeline,
      [{ assetId: 'ast_bars', versionId: 'av_bars_1', atSeconds: 1, label: '字'.repeat(33) }],
      assets,
    ),
  )
  assert.equal(longLabel.message, '图片说明最多 32 个字。')
  expectManuscriptError('MANUSCRIPT_INSERTION_OVERLAP', () =>
    buildInsertions(
      timeline,
      [
        { assetId: 'ast_bars', versionId: 'av_bars_1', atSeconds: 1, durationSeconds: 3 },
        { assetId: 'ast_cat', versionId: 'av_cat_1', atSeconds: 2, durationSeconds: 1 },
      ],
      assets,
    ),
  )
  expectManuscriptError('MANUSCRIPT_ASSET_UNAVAILABLE', () =>
    buildInsertions(timeline, [{ assetId: 'ast_missing', versionId: 'av_x', atSeconds: 1 }], assets),
  )
})

function snapshotInputOf() {
  return {
    source: validateSource(sourceOf('今天去公园，看到一只猫。')),
    timeline: validateTimeline({ fps: 30, frameCount: 150 }),
    cueInputs: [
      { id: 'cue_1', fromFrame: 0, toFrame: 45, text: '今天去公圆' },
      { id: 'cue_2', fromFrame: 45, toFrame: 90, text: '看到一只猫' },
    ],
    finalCues: [{ id: 'cue_2', text: '看到一只小猫。' }],
    insertionInputs: [{ assetId: 'ast_bars', versionId: 'av_bars_1', atSeconds: 1 }],
    assets: new Map([[insertionAssetKey('ast_bars', 'av_bars_1'), imageAsset()]]),
  }
}

function initialSummaryOf(snapshot: Parameters<typeof summaryOf>[0]) {
  return summaryOf(snapshot, {
    revision: 0,
    kind: 'initial',
    createdAt: '2026-01-01T00:00:00.000Z',
    createdByUserId: 'user-1',
  })
}

function recordOf(snapshot: Parameters<typeof summaryOf>[0], summary: ReturnType<typeof summaryOf>) {
  return {
    id: 'rev-0',
    scope: { workspaceId: 'ws', ownerNamespace: 'owner', workbench: 'cy' as const, projectId: 'prj' },
    revision: 0,
    snapshot,
    summary,
    createdByUserId: 'user-1',
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

test('快照、摘要与修订记录可完整回读', () => {
  const { snapshot, plan } = buildSnapshot(snapshotInputOf())
  assert.equal(snapshot.alignment.mode, 'aligned')
  assert.equal(snapshot.cues[0]?.text, '今天去公园，')
  assert.equal(snapshot.cues[1]?.text, '看到一只小猫。')
  assert.equal(snapshot.cues[1]?.edited, true)
  assert.equal(plan.segments[1]?.kind, 'insertion')
  const summary = initialSummaryOf(snapshot)
  assert.equal(summary.description, '初版原稿 · 自动匹配 · 插图 1 张')
  assert.equal(summary.cueCount, 2)
  assert.equal(summary.correctedCount, 2)
  assert.equal(summary.editedCount, 1)
  assert.equal(summary.planSegments[1]?.kind, 'insertion')
  const detail = detailOf(recordOf(snapshot, summary))
  assert.equal(detail.plan.segments[1]?.fromFrame, 30)
  const row = manuscriptRecordOf({
    id: 'rev-0',
    workspaceId: 'ws',
    ownerNamespace: 'owner',
    workbench: 'cy',
    projectId: 'prj',
    revision: 0,
    snapshotJson: snapshot,
    summaryJson: summary,
    createdByUserId: 'user-1',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  })
  assert.equal(row.createdAt, '2026-01-01T00:00:00.000Z')
})

test('状态汇总与独立分析结果可回读', () => {
  const { snapshot } = buildSnapshot(snapshotInputOf())
  const summary = initialSummaryOf(snapshot)
  const state = stateOf([recordOf(snapshot, summary)])
  assert.equal(state.initialized, true)
  assert.equal(state.currentRevision, 0)
  assert.equal(state.active?.snapshot.source.text, '今天去公园，看到一只猫。')
  const empty = stateOf([])
  assert.equal(empty.initialized, false)
  assert.equal(empty.active, null)
  const analysis = analyzeManuscript({
    text: '今天去公园，看到一只猫。',
    timeline: { fps: 30, frameCount: 150 },
    recognizedCues: [
      { fromFrame: 0, toFrame: 45, text: '今天去公圆' },
      { fromFrame: 45, toFrame: 90, text: '看到一只猫' },
    ],
  })
  assert.equal(analysis.mode, 'aligned')
  assert.equal(analysis.cues[0]?.text, '今天去公园，')
  assert.equal(analysis.punctuation.clean, true)
})
