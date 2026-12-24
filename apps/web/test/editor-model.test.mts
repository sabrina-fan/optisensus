import assert from 'node:assert/strict'
import { test } from 'node:test'
import { editorBasePath, EditorApiError } from '../lib/editor-client.ts'
import {
  activeReplacementAt,
  activeSubtitleAt,
  assetKindLabel,
  assetKindOf,
  createReplacementRow,
  createSubtitleRow,
  defaultReplacementAsset,
  defaultSourceAsset,
  draftFromSnapshot,
  editorAssetOptions,
  editorAssetRefKey,
  frameAtTime,
  initPayloadOf,
  parseEditorDetail,
  parseEditorState,
  revisionKindLabel,
  savePayloadOf,
  secondsLabel,
  segmentDescription,
  segmentKindLabel,
  videoAssetOptions,
} from '../lib/editor-model.ts'
import type { EditorRevisionDetail, EditorRevisionSummary, EditorSnapshot } from '../lib/editor-types.ts'
import type { PreviewAssetSummary } from '../lib/preview-model.ts'

const asset = {
  assetId: 'ast_1',
  versionId: 'av_1',
  name: '源视频',
  kind: 'video' as const,
  contentType: 'video/mp4',
  fileName: 'source.mp4',
  sha256: 'a'.repeat(64),
  byteSize: 100,
}

const imageAsset = {
  ...asset,
  assetId: 'ast_img',
  versionId: 'av_img',
  name: '替换图',
  kind: 'image' as const,
  contentType: 'image/png',
  fileName: 'image.png',
}

const snapshot: EditorSnapshot = {
  formatVersion: 1,
  source: { nodeId: 'video-main', asset, width: 1080, height: 1920, fps: 30, frameCount: 60 },
  audio: {
    trackId: 'audio-original',
    source: 'original',
    assetId: 'ast_1',
    versionId: 'av_1',
    fileName: 'source.mp4',
    preserved: true,
  },
  replacements: [{ nodeId: 'video-main', instance: 'main', fromFrame: 0, toFrame: 30, asset: imageAsset }],
  subtitles: [{ id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '开场口播' }],
}

const summary: EditorRevisionSummary = {
  revision: 1,
  kind: 'revision',
  description: '替换首秒 · 保留原音轨',
  createdAt: '2026-12-24T00:00:00.000Z',
  createdByUserId: 'user-1',
  durationSeconds: 2,
  width: 1080,
  height: 1920,
  fps: 30,
  frameCount: 60,
  source: { assetId: 'ast_1', versionId: 'av_1', name: '源视频', kind: 'video' },
  audio: { ...snapshot.audio },
  replacementCount: 1,
  replacements: [
    {
      fromFrame: 0,
      toFrame: 30,
      startSeconds: 0,
      endSeconds: 1,
      assetId: 'ast_img',
      versionId: 'av_img',
      name: '替换图',
      kind: 'image',
    },
  ],
  subtitleCount: 1,
  subtitles: [{ fromFrame: 0, toFrame: 30, startSeconds: 0, endSeconds: 1, text: '开场口播' }],
}

const detail: EditorRevisionDetail = {
  revision: 1,
  summary,
  snapshot,
  preview: {
    revision: 1,
    width: 1080,
    height: 1920,
    fps: 30,
    frameCount: 60,
    durationSeconds: 2,
    source: asset,
    audio: { ...snapshot.audio },
    subtitles: [
      { id: 'sub_intro', fromFrame: 0, toFrame: 30, startSeconds: 0, endSeconds: 1, text: '开场口播' },
    ],
    segments: [
      { kind: 'replacement', fromFrame: 0, toFrame: 30, startSeconds: 0, endSeconds: 1, asset: imageAsset },
      { kind: 'source', fromFrame: 30, toFrame: 60, startSeconds: 1, endSeconds: 2, asset },
    ],
  },
}

const previewAssets: PreviewAssetSummary[] = [
  {
    id: 'ast_1',
    name: '源视频',
    currentVersion: {
      versionId: 'av_1',
      fileName: 'source.mp4',
      contentType: 'video/mp4',
      byteSize: 100,
      sha256: 'a'.repeat(64),
    },
  },
  {
    id: 'ast_img',
    name: '替换图',
    currentVersion: {
      versionId: 'av_img',
      fileName: 'image.png',
      contentType: 'image/png',
      byteSize: 50,
      sha256: 'b'.repeat(64),
    },
  },
  {
    id: 'ast_audio',
    name: '原音轨',
    currentVersion: {
      versionId: 'av_audio',
      fileName: 'audio.mp3',
      contentType: 'audio/mpeg',
      byteSize: 50,
      sha256: 'c'.repeat(64),
    },
  },
  { id: 'ast_empty', name: '空素材', currentVersion: null },
]

test('工程剪辑路径与响应解析校验状态和详情', () => {
  assert.equal(
    editorBasePath('ws 1', 'proj/2'),
    '/api/workbench/workspaces/ws%201/workbenches/cy/projects/proj%2F2/editor',
  )
  const state = parseEditorState({
    status: 'ok',
    editor: { initialized: true, currentRevision: 1, revisions: [summary], active: detail },
  })
  assert.equal(state.initialized, true)
  assert.equal(state.currentRevision, 1)
  assert.equal(state.active?.summary.description, '替换首秒 · 保留原音轨')
  assert.deepEqual(
    parseEditorState({
      status: 'ok',
      editor: { initialized: false, currentRevision: null, revisions: [], active: null },
    }),
    {
      initialized: false,
      currentRevision: null,
      revisions: [],
      active: null,
    },
  )
  assert.equal(parseEditorDetail({ status: 'ok', detail }).revision, 1)
  assert.throws(() => parseEditorState({ status: 'ok' }), /响应异常/u)
  assert.throws(
    () =>
      parseEditorState({ status: 'ok', editor: { initialized: true, currentRevision: '1', revisions: [] } }),
    /响应异常/u,
  )
  assert.throws(() => parseEditorDetail({ status: 'ok', detail: { revision: 1 } }), /响应异常/u)
  const error = new EditorApiError('EDITOR_REVISION_STALE', '工程已更新，请重新打开后修改。', 409)
  assert.equal(error.name, 'EditorApiError')
  assert.equal(error.code, 'EDITOR_REVISION_STALE')
  assert.equal(error.status, 409)
})

test('素材类型识别、选项过滤与默认选择保留视频源与图片替换', () => {
  assert.equal(assetKindOf('IMAGE/PNG'), 'image')
  assert.equal(assetKindOf('video/mp4; codecs=avc1'), 'video')
  assert.equal(assetKindOf('audio/mpeg'), null)
  assert.equal(assetKindLabel('image'), '图片')
  assert.equal(assetKindLabel('video'), '视频')
  const options = editorAssetOptions(previewAssets)
  assert.deepEqual(
    options.map((entry) => [entry.id, entry.kind, entry.versionId]),
    [
      ['ast_1', 'video', 'av_1'],
      ['ast_img', 'image', 'av_img'],
    ],
  )
  assert.deepEqual(
    videoAssetOptions(options).map((entry) => entry.id),
    ['ast_1'],
  )
  assert.equal(defaultSourceAsset(options)?.id, 'ast_1')
  assert.equal(defaultReplacementAsset(options)?.id, 'ast_img')
  assert.equal(editorAssetRefKey('ast_1', 'av_1'), 'ast_1:av_1')
})

test('草稿从快照恢复并构造保存与初始化载荷', () => {
  const draft = draftFromSnapshot(snapshot)
  assert.deepEqual(draft.replacements, [
    { key: 'replacement-0-ast_img', assetId: 'ast_img', versionId: 'av_img', fromFrame: 0, toFrame: 30 },
  ])
  draft.subtitles.push({ key: 'new', fromFrame: 30, toFrame: 60, text: '保留后半段' })
  assert.deepEqual(draft.subtitles, [
    { key: 'sub_intro', id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '开场口播' },
    { key: 'new', fromFrame: 30, toFrame: 60, text: '保留后半段' },
  ])
  assert.deepEqual(savePayloadOf(1, draft), {
    expectedRevision: 1,
    replacements: [{ fromFrame: 0, toFrame: 30, assetId: 'ast_img', versionId: 'av_img' }],
    subtitles: [
      { id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '开场口播' },
      { fromFrame: 30, toFrame: 60, text: '保留后半段' },
    ],
  })
  const init = initPayloadOf(
    {
      sourceAssetId: 'ast_1',
      width: 1080,
      height: 1920,
      fps: 30,
      frameCount: 60,
      subtitles: [createSubtitleRow('s1', 30, 60)],
    },
    defaultSourceAsset(editorAssetOptions(previewAssets)),
  )
  assert.deepEqual(init, {
    source: { assetId: 'ast_1', versionId: 'av_1' },
    width: 1080,
    height: 1920,
    fps: 30,
    frameCount: 60,
    subtitles: [{ fromFrame: 0, toFrame: 30, text: '' }],
  })
  assert.deepEqual(
    createReplacementRow('r1', defaultReplacementAsset(editorAssetOptions(previewAssets)), 30, 60),
    {
      key: 'r1',
      assetId: 'ast_img',
      versionId: 'av_img',
      fromFrame: 0,
      toFrame: 30,
    },
  )
  assert.equal(
    createReplacementRow('r2', defaultReplacementAsset(editorAssetOptions(previewAssets)), 30, 10).toFrame,
    10,
  )
})

test('播放时间换算、活动替换与字幕边界及摘要文案', () => {
  assert.equal(frameAtTime(0, 30, 60), 0)
  assert.equal(frameAtTime(0.99, 30, 60), 29)
  assert.equal(frameAtTime(1, 30, 60), 30)
  assert.equal(frameAtTime(99, 30, 60), 59)
  assert.equal(frameAtTime(Number.NaN, 30, 60), 0)
  assert.equal(activeReplacementAt(snapshot, 0)?.asset.assetId, 'ast_img')
  assert.equal(activeReplacementAt(snapshot, 29)?.asset.assetId, 'ast_img')
  assert.equal(activeReplacementAt(snapshot, 30), undefined)
  assert.equal(activeSubtitleAt(snapshot, 29)?.id, 'sub_intro')
  assert.equal(activeSubtitleAt(snapshot, 30), undefined)
  assert.equal(secondsLabel(0.8), '0.8s')
  assert.equal(revisionKindLabel(summary), '修订')
  assert.equal(revisionKindLabel({ ...summary, kind: 'initial', revision: 0 }), '初版')
  assert.equal(segmentKindLabel('replacement'), '替换')
  assert.equal(segmentKindLabel('source'), '源片')
  assert.equal(segmentDescription(detail.preview.segments[0]!), '替换片段 · 0-30 帧（0s-1s）· 替换图')
  assert.equal(segmentDescription(detail.preview.segments[1]!), '源片段 · 30-60 帧（1s-2s）· 源视频')
})
