import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  draftPlanOf,
  createInsertionDraft,
  editorSeedOf,
  insertionDraftsOfSnapshot,
  manuscriptAssetOptions,
  sourceDraftOfSnapshot,
  submitBodyOf,
  analyzeBodyOf,
  draftCuesOf,
  updateCueText,
  restoreCueText,
  timelineOfFrames,
  MODE_LABELS,
} from '../lib/manuscript-model.ts'
import {
  parseManuscriptAnalysis,
  parseManuscriptDetail,
  parseManuscriptState,
} from '../lib/manuscript-wire.ts'
import type { ManuscriptAssetOption, ManuscriptSnapshot } from '../lib/manuscript-types.ts'

function options(): ManuscriptAssetOption[] {
  return [
    {
      assetId: 'ast_bars',
      versionId: 'av_bars_1',
      name: '书页 bars',
      kind: 'image',
      contentType: 'image/png',
      fileName: 'bars.png',
    },
    {
      assetId: 'ast_cat',
      versionId: 'av_cat_1',
      name: '书页 cat',
      kind: 'image',
      contentType: 'image/png',
      fileName: 'cat.png',
    },
  ]
}

function draftAt(
  key: string,
  assetIndex: number,
  atSeconds: string,
  extra: Partial<{ durationSeconds: string; label: string }> = {},
) {
  const asset = options()[assetIndex]
  const base = createInsertionDraft(key, asset, atSeconds)
  return { ...base, ...extra }
}

test('草稿插图预览在 30 fps 命中第 30 与 38 帧与多图落点', () => {
  const assets = options()
  const one = draftPlanOf({ fps: 30, frameCount: 150 }, [draftAt('a', 0, '1')], assets)
  assert.equal(one.error, null)
  assert.deepEqual(
    one.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['source', 0, 30],
      ['insertion', 30, 127],
      ['source', 127, 150],
    ],
  )
  assert.equal(one.insertions[0]?.startFrame, 30)
  assert.equal(one.insertions[0]?.label, '用户提供的截图')
  assert.equal(one.insertions[0]?.durationSeconds, 3.24)
  assert.deepEqual(one.insertions[0]?.input, {
    assetId: 'ast_bars',
    versionId: 'av_bars_1',
    atSeconds: 1,
  })
  const later = draftPlanOf(
    { fps: 30, frameCount: 180 },
    [draftAt('a', 0, '1.25', { label: ' 第二张   书页 ', durationSeconds: '2' })],
    assets,
  )
  assert.equal(later.error, null)
  assert.deepEqual(
    later.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['source', 0, 38],
      ['insertion', 38, 98],
      ['source', 98, 180],
    ],
  )
  assert.deepEqual(later.insertions[0]?.input, {
    assetId: 'ast_bars',
    versionId: 'av_bars_1',
    atSeconds: 1.25,
    durationSeconds: 2,
    label: '第二张 书页',
  })
  const multi = draftPlanOf(
    { fps: 30, frameCount: 150 },
    [
      draftAt('a', 0, '1', { durationSeconds: '2' }),
      draftAt('b', 1, '4.5', { durationSeconds: '2', label: '第二张' }),
    ],
    assets,
  )
  assert.equal(multi.error, null)
  assert.deepEqual(
    multi.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['source', 0, 30],
      ['insertion', 30, 90],
      ['source', 90, 135],
      ['insertion', 135, 150],
    ],
  )
})

test('草稿插图校验时间、时长、说明、重叠与素材错误', () => {
  const assets = options()
  const timeline = { fps: 30, frameCount: 150 }
  const errorOf = (insertions: ReturnType<typeof draftAt>[]) =>
    draftPlanOf(timeline, insertions, assets).error
  assert.equal(errorOf([draftAt('a', 0, '5')]), '截图时间超过配音时长，请修改后再生成。')
  assert.equal(errorOf([draftAt('a', 0, '1800')]), '截图时间无效。')
  assert.equal(errorOf([draftAt('a', 0, '1', { durationSeconds: '0' })]), '插图时长无效。')
  assert.equal(errorOf([draftAt('a', 0, '1', { label: '字'.repeat(33) })]), '图片说明最多 32 个字。')
  assert.equal(
    errorOf([draftAt('a', 0, '1', { durationSeconds: '3' }), draftAt('b', 1, '2', { durationSeconds: '1' })]),
    '插图时段不能重叠。',
  )
  const missing = createInsertionDraft('x', undefined, '1')
  assert.equal(draftPlanOf(timeline, [missing], assets).error, '请先选择插图素材。')
})

function snapshotOf(): ManuscriptSnapshot {
  return {
    formatVersion: 1,
    source: {
      format: 'txt',
      fileName: '合成文案.txt',
      byteSize: 32,
      parsedBy: 'browser',
      digest: 'a'.repeat(64),
      charCount: 12,
      text: '今天去公园，看到一只猫。',
      paragraphs: ['今天去公园，看到一只猫。'],
    },
    timeline: { fps: 30, frameCount: 150, durationSeconds: 5 },
    alignment: {
      mode: 'aligned',
      similarity: 0.9,
      corrections: [{ cueId: 'cue_1', before: '今天去公圆', after: '今天去公园，' }],
    },
    recognizedCues: [{ id: 'cue_1', fromFrame: 0, toFrame: 45, text: '今天去公圆' }],
    cues: [
      {
        id: 'cue_1',
        fromFrame: 0,
        toFrame: 45,
        heardText: '今天去公圆',
        autoText: '今天去公园，',
        text: '今天去公园，',
        corrected: true,
        edited: false,
      },
    ],
    punctuation: { issues: [], clean: true },
    insertions: [
      {
        id: 'ins_1',
        asset: {
          assetId: 'ast_bars',
          versionId: 'av_bars_1',
          name: '书页 bars',
          kind: 'image',
          contentType: 'image/png',
          fileName: 'bars.png',
          sha256: 'b'.repeat(64),
          byteSize: 128,
        },
        atSeconds: 1,
        durationSeconds: 3.24,
        startFrame: 30,
        endFrame: 127,
        label: '用户提供的截图',
      },
    ],
  }
}

test('快照恢复草稿并生成提交与匹配载荷', () => {
  const snapshot = snapshotOf()
  const source = sourceDraftOfSnapshot(snapshot)
  assert.equal(source.text, snapshot.source.text)
  const cues = draftCuesOf(snapshot.cues)
  const edited = updateCueText(cues, 'cue_1', '今天去公园。')
  assert.equal(edited[0]?.text, '今天去公园。')
  assert.equal(restoreCueText(edited, 'cue_1')[0]?.text, '今天去公园，')
  const insertions = insertionDraftsOfSnapshot(snapshot)
  assert.equal(insertions[0]?.atSeconds, '1')
  const plan = draftPlanOf(snapshot.timeline, insertions, options())
  assert.equal(plan.error, null)
  const body = submitBodyOf({
    source,
    timeline: { fps: 30, frameCount: 150 },
    cues: edited,
    insertions: plan.insertions.map((item) => item.input),
  })
  assert.equal(body.manuscript.text, '今天去公园，看到一只猫。')
  assert.equal(body.recognizedCues[0]?.text, '今天去公圆')
  assert.equal(body.finalCues[0]?.text, '今天去公园。')
  assert.equal(body.insertions[0]?.atSeconds, 1)
  const analyzed = analyzeBodyOf({
    text: snapshot.source.text,
    timeline: { fps: 30, frameCount: 150 },
    cues: [{ id: 'cue_1', fromFrame: 0, toFrame: 45, text: '今天去公圆' }],
  })
  assert.equal(analyzed.text, '今天去公园，看到一只猫。')
  assert.equal(analyzed.recognizedCues.length, 1)
  assert.equal(MODE_LABELS.aligned, '自动匹配')
  assert.equal(timelineOfFrames(30, 150).durationSeconds, 5)
})

test('素材过滤只保留当前版本为图片的素材', () => {
  const assets = manuscriptAssetOptions([
    {
      id: 'ast_bars',
      name: '书页 bars',
      currentVersion: {
        versionId: 'av_bars_1',
        fileName: 'bars.png',
        contentType: 'image/png',
        byteSize: 1,
        sha256: 'c',
      },
    },
    {
      id: 'ast_video',
      name: '视频',
      currentVersion: {
        versionId: 'av_v_1',
        fileName: 'v.mp4',
        contentType: 'video/mp4',
        byteSize: 1,
        sha256: 'd',
      },
    },
    { id: 'ast_empty', name: '空', currentVersion: null },
  ])
  assert.deepEqual(
    assets.map((asset) => asset.assetId),
    ['ast_bars'],
  )
})

test('编辑器时间线种子可复用时间线、字幕并拒绝空状态', () => {
  const seed = editorSeedOf({
    initialized: true,
    currentRevision: 0,
    revisions: [],
    active: {
      revision: 0,
      summary: {} as never,
      preview: {} as never,
      snapshot: {
        formatVersion: 1,
        source: {
          nodeId: 'video-main',
          asset: {
            assetId: 'ast_source',
            versionId: 'av_source_1',
            name: '源',
            kind: 'video',
            contentType: 'video/mp4',
            fileName: 'source.mp4',
            sha256: 'e',
            byteSize: 1,
          },
          width: 1080,
          height: 1920,
          fps: 30,
          frameCount: 150,
        },
        audio: {
          trackId: 'original',
          source: 'source',
          assetId: 'ast_source',
          versionId: 'av_source_1',
          fileName: 'source.mp4',
          preserved: true,
        },
        replacements: [],
        subtitles: [
          { id: 'sub_1', fromFrame: 0, toFrame: 45, text: '今天去公圆' },
          { id: 'sub_2', fromFrame: 45, toFrame: 90, text: '看到一只猫' },
        ],
      },
    },
  })
  assert.equal(seed?.fps, 30)
  assert.equal(seed?.frameCount, 150)
  assert.equal(seed?.cues.length, 2)
  assert.equal(editorSeedOf(null), null)
})

function summaryAndPlan() {
  const snapshot = snapshotOf()
  const summary = {
    revision: 0,
    kind: 'initial',
    description: '初版原稿 · 自动匹配 · 插图 1 张',
    createdAt: '2026-01-01T00:00:00.000Z',
    createdByUserId: 'user-1',
    timeline: snapshot.timeline,
    source: {
      format: 'txt',
      fileName: '合成文案.txt',
      byteSize: 32,
      parsedBy: 'browser',
      digest: 'a'.repeat(64),
      charCount: 12,
      paragraphCount: 1,
    },
    mode: 'aligned',
    similarity: 0.9,
    cueCount: 1,
    correctedCount: 1,
    editedCount: 0,
    punctuationIssueCount: 0,
    insertionCount: 1,
    planSegments: [{ kind: 'source', fromFrame: 0, toFrame: 150, startSeconds: 0, endSeconds: 5 }],
  }
  const plan = {
    fps: 30,
    frameCount: 150,
    durationSeconds: 5,
    segments: [
      { kind: 'source', fromFrame: 0, toFrame: 30, startSeconds: 0, endSeconds: 1 },
      {
        kind: 'insertion',
        fromFrame: 30,
        toFrame: 127,
        startSeconds: 1,
        endSeconds: 4.233333,
        insertionId: 'ins_1',
        asset: snapshot.insertions[0]?.asset,
        label: '用户提供的截图',
        atSeconds: 1,
        durationSeconds: 3.24,
      },
      { kind: 'source', fromFrame: 127, toFrame: 150, startSeconds: 4.233333, endSeconds: 5 },
    ],
  }
  return { snapshot, summary, detail: { revision: 0, summary, snapshot, plan } }
}

test('响应解析器校验状态与修订详情', () => {
  const { snapshot, summary, detail } = summaryAndPlan()
  const state = parseManuscriptState({
    status: 'ok',
    manuscript: { initialized: true, currentRevision: 0, revisions: [summary], active: detail },
  })
  assert.equal(state.active?.revision, 0)
  assert.equal(state.revisions.length, 1)
  const parsedDetail = parseManuscriptDetail({ status: 'ok', detail })
  assert.equal(parsedDetail.plan.segments.length, 3)
  assert.throws(() => parseManuscriptState({ status: 'ok', manuscript: { initialized: true } }))
  assert.throws(() =>
    parseManuscriptDetail({
      status: 'ok',
      detail: { revision: 0, summary: { ...summary, revision: 1 }, snapshot, plan: detail.plan },
    }),
  )
})

test('响应解析器校验分析载荷并拒绝非法结构', () => {
  const { snapshot } = summaryAndPlan()
  const analysis = parseManuscriptAnalysis({
    status: 'ok',
    analysis: {
      mode: 'aligned',
      similarity: 0.9,
      corrections: snapshot.alignment.corrections,
      punctuation: snapshot.punctuation,
      cues: snapshot.cues,
    },
  })
  assert.equal(analysis.mode, 'aligned')
  assert.equal(analysis.cues.length, 1)
  assert.throws(() => parseManuscriptAnalysis({ status: 'ok', analysis: { mode: 'unknown' } }))
})
