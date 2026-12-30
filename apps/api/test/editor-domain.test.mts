import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EditorError } from '../src/editor/errors.ts'
import {
  buildInitialSnapshot,
  buildRevisionSnapshot,
  editorAssetKey,
  editorPreview,
  revisionSummary,
} from '../src/editor/timeline.ts'
import type { EditorAssetRef } from '../src/editor/types.ts'

function videoAsset(overrides: Partial<EditorAssetRef> = {}): EditorAssetRef {
  return {
    assetId: 'ast_source',
    versionId: 'av_source_1',
    name: '合成口播视频',
    kind: 'video',
    contentType: 'video/mp4',
    fileName: 'source.mp4',
    sha256: 'a'.repeat(64),
    byteSize: 48,
    ...overrides,
  }
}

function imageAsset(overrides: Partial<EditorAssetRef> = {}): EditorAssetRef {
  return {
    assetId: 'ast_grid',
    versionId: 'av_grid_1',
    name: '首秒替换图',
    kind: 'image',
    contentType: 'image/png',
    fileName: 'grid.png',
    sha256: 'b'.repeat(64),
    byteSize: 96,
    ...overrides,
  }
}

function expectEditorError(code: string, run: () => unknown): EditorError {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof EditorError, `应抛出 EditorError，实际 ${String(error)}`)
    assert.equal(error.code, code)
    return error
  }
  assert.fail(`应抛出 ${code}`)
}

function initialSnapshot() {
  return buildInitialSnapshot(
    {
      width: 1080,
      height: 1920,
      fps: 30,
      frameCount: 60,
      subtitles: [{ id: 'sub_intro', fromFrame: 0, toFrame: 24, text: '开场口播' }],
    },
    videoAsset(),
  )
}

test('初版时间线固定源素材、原音轨与字幕，并生成逐帧预览计划', () => {
  const snapshot = initialSnapshot()
  assert.equal(snapshot.formatVersion, 1)
  assert.equal(snapshot.source.nodeId, 'video-main')
  assert.deepEqual(snapshot.source.asset, videoAsset())
  assert.deepEqual(snapshot.audio, {
    trackId: 'audio-original',
    source: 'original',
    assetId: 'ast_source',
    versionId: 'av_source_1',
    fileName: 'source.mp4',
    preserved: true,
  })
  assert.deepEqual(snapshot.replacements, [])
  assert.equal(snapshot.subtitles.length, 1)
  assert.equal(snapshot.subtitles[0]?.text, '开场口播')
  const summary = revisionSummary(snapshot, {
    revision: 0,
    createdAt: '2026-12-24T00:00:00.000Z',
    createdByUserId: 'user-1',
  })
  assert.equal(summary.kind, 'initial')
  assert.equal(summary.description, '初版时间线 · 保留原音轨')
  assert.equal(summary.audio.versionId, 'av_source_1')
  assert.equal(summary.audio.preserved, true)
  const preview = editorPreview(snapshot, 0)
  assert.equal(preview.durationSeconds, 2)
  assert.deepEqual(
    preview.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [['source', 0, 60]],
  )
  assert.equal(preview.subtitles[0]?.text, '开场口播')
  assert.equal(preview.subtitles[0]?.startSeconds, 0)
  assert.equal(preview.subtitles[0]?.endSeconds, 0.8)
})

test('替换首秒生成新修订，保留源素材与原音轨并生成替换与源片段', () => {
  const previous = initialSnapshot()
  const assets = new Map([[editorAssetKey('ast_grid', 'av_grid_1'), imageAsset()]])
  const snapshot = buildRevisionSnapshot(
    previous,
    {
      replacements: [{ fromFrame: 0, toFrame: 30, assetId: 'ast_grid', versionId: 'av_grid_1' }],
      subtitles: [
        { id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '换首秒后的开场' },
        { fromFrame: 30, toFrame: 60, text: '保留后半段' },
      ],
    },
    assets,
  )
  assert.deepEqual(snapshot.source, previous.source)
  assert.deepEqual(snapshot.audio, previous.audio)
  assert.equal(snapshot.audio.versionId, previous.audio.versionId)
  assert.equal(snapshot.replacements.length, 1)
  assert.deepEqual(snapshot.replacements[0], {
    nodeId: 'video-main',
    instance: 'main',
    fromFrame: 0,
    toFrame: 30,
    asset: imageAsset(),
  })
  assert.equal(snapshot.subtitles.length, 2)
  assert.ok(snapshot.subtitles[1]?.id.startsWith('sub_'))
  const summary = revisionSummary(snapshot, {
    revision: 1,
    createdAt: '2026-12-24T00:01:00.000Z',
    createdByUserId: 'user-1',
  })
  assert.equal(summary.kind, 'revision')
  assert.equal(summary.description, '替换首秒 · 保留原音轨')
  assert.equal(summary.replacementCount, 1)
  assert.equal(summary.replacements[0]?.startSeconds, 0)
  assert.equal(summary.replacements[0]?.endSeconds, 1)
  assert.equal(summary.subtitleCount, 2)
  const preview = editorPreview(snapshot, 1)
  assert.deepEqual(
    preview.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['replacement', 0, 30],
      ['source', 30, 60],
    ],
  )
  assert.equal(preview.segments[0]?.asset.assetId, 'ast_grid')
  assert.equal(preview.segments[1]?.asset.assetId, 'ast_source')
  assert.equal(preview.subtitles[0]?.endSeconds, 1)
  assert.equal(preview.audio.preserved, true)
})

test('拒绝重叠替换，但允许相邻区段并保持排序', () => {
  const previous = initialSnapshot()
  const assets = new Map([[editorAssetKey('ast_grid', 'av_grid_1'), imageAsset()]])
  const overlap = expectEditorError('EDITOR_REPLACEMENT_OVERLAP', () =>
    buildRevisionSnapshot(
      previous,
      {
        replacements: [
          { fromFrame: 0, toFrame: 30, assetId: 'ast_grid', versionId: 'av_grid_1' },
          { fromFrame: 29, toFrame: 45, assetId: 'ast_grid', versionId: 'av_grid_1' },
        ],
        subtitles: [],
      },
      assets,
    ),
  )
  assert.match(overlap.message, /不能重叠/u)
  const adjacent = buildRevisionSnapshot(
    previous,
    {
      replacements: [
        { fromFrame: 30, toFrame: 60, assetId: 'ast_grid', versionId: 'av_grid_1' },
        { fromFrame: 0, toFrame: 30, assetId: 'ast_grid', versionId: 'av_grid_1' },
      ],
      subtitles: [],
    },
    assets,
  )
  assert.deepEqual(
    adjacent.replacements.map((entry) => [entry.fromFrame, entry.toFrame]),
    [
      [0, 30],
      [30, 60],
    ],
  )
})

test('拒绝越界、空区段、未知素材、错误字幕与非法选段字段', () => {
  const previous = initialSnapshot()
  const assets = new Map([[editorAssetKey('ast_grid', 'av_grid_1'), imageAsset()]])
  for (const replacement of [
    { fromFrame: 0, toFrame: 61, assetId: 'ast_grid', versionId: 'av_grid_1' },
    { fromFrame: 30, toFrame: 30, assetId: 'ast_grid', versionId: 'av_grid_1' },
    { fromFrame: -1, toFrame: 10, assetId: 'ast_grid', versionId: 'av_grid_1' },
    { fromFrame: 0, toFrame: 30, assetId: 'ast_missing', versionId: 'av_missing' },
    { fromFrame: 0, toFrame: 30, assetId: 'ast_grid', versionId: 'av_grid_1', nodeId: 'other-node' },
    {
      fromFrame: 0,
      toFrame: 30,
      assetId: 'ast_grid',
      versionId: 'av_grid_1',
      sourceIn: 0,
      sourceFrames: 10,
    },
    {
      fromFrame: 0,
      toFrame: 30,
      assetId: 'ast_grid',
      versionId: 'av_grid_1',
      sourceIn: 0,
      sourceFrames: 10,
      endMode: 'freeze',
    },
  ]) {
    assert.throws(
      () => buildRevisionSnapshot(previous, { replacements: [replacement as never], subtitles: [] }, assets),
      (error: unknown) => error instanceof EditorError,
    )
  }
  expectEditorError('EDITOR_REPLACEMENT_ASSET_INVALID', () =>
    buildRevisionSnapshot(
      previous,
      {
        replacements: [
          {
            fromFrame: 0,
            toFrame: 30,
            assetId: 'ast_grid',
            versionId: 'av_grid_1',
            sourceIn: 0,
            sourceFrames: 10,
            endMode: 'loop',
          },
        ],
        subtitles: [],
      },
      assets,
    ),
  )
})

test('拒绝空区段字幕与重复字幕编号', () => {
  const previous = initialSnapshot()
  const assets = new Map([[editorAssetKey('ast_grid', 'av_grid_1'), imageAsset()]])
  expectEditorError('EDITOR_SUBTITLE_INVALID', () =>
    buildRevisionSnapshot(
      previous,
      { replacements: [], subtitles: [{ id: 'sub_bad', fromFrame: 20, toFrame: 20, text: '空' }] },
      assets,
    ),
  )
  expectEditorError('EDITOR_SUBTITLE_INVALID', () =>
    buildRevisionSnapshot(
      previous,
      { replacements: [], subtitles: [{ id: 'sub_bad', fromFrame: 0, toFrame: 20, text: '   ' }] },
      assets,
    ),
  )
  expectEditorError('EDITOR_SUBTITLE_DUPLICATE', () =>
    buildRevisionSnapshot(
      previous,
      {
        replacements: [],
        subtitles: [
          { id: 'sub_same', fromFrame: 0, toFrame: 10, text: '一' },
          { id: 'sub_same', fromFrame: 10, toFrame: 20, text: '二' },
        ],
      },
      assets,
    ),
  )
})

test('视频替换素材允许全量选段字段，源素材不能作为图片替换校验通过', () => {
  const previous = initialSnapshot()
  const replacementVideo = videoAsset({
    assetId: 'ast_clip',
    versionId: 'av_clip_1',
    name: '替换视频',
    fileName: 'clip.mp4',
  })
  const assets = new Map([[editorAssetKey('ast_clip', 'av_clip_1'), replacementVideo]])
  const snapshot = buildRevisionSnapshot(
    previous,
    {
      replacements: [
        {
          fromFrame: 0,
          toFrame: 30,
          assetId: 'ast_clip',
          versionId: 'av_clip_1',
          sourceIn: 3,
          sourceFrames: 12,
          endMode: 'hold',
        },
      ],
      subtitles: [],
    },
    assets,
  )
  assert.equal(snapshot.replacements[0]?.asset.kind, 'video')
  assert.equal(snapshot.replacements[0]?.sourceIn, 3)
  assert.equal(snapshot.replacements[0]?.sourceFrames, 12)
  assert.equal(snapshot.replacements[0]?.endMode, 'hold')
  expectEditorError('EDITOR_SOURCE_UNSUPPORTED', () =>
    buildInitialSnapshot({ width: 1080, height: 1920, fps: 30, frameCount: 30, subtitles: [] }, imageAsset()),
  )
})

test('CY-LAYER-REPLACE 旧快照只改插画时保留整条底片，拒绝未知层回读或直接清空', () => {
  const legacy = initialSnapshot()
  delete legacy.layers
  const asset = imageAsset()
  const assets = new Map([[editorAssetKey(asset.assetId, asset.versionId), asset]])
  const snapshot = buildRevisionSnapshot(
    legacy,
    {
      replacements: [
        {
          nodeId: 'scene-art',
          instance: 'main',
          fromFrame: 12,
          toFrame: 36,
          assetId: asset.assetId,
          versionId: asset.versionId,
        },
      ],
      subtitles: [],
    },
    assets,
  )
  assert.deepEqual(
    editorPreview(snapshot, 1).segments.map((row) => [row.kind, row.fromFrame, row.toFrame]),
    [
      ['source', 0, 60],
      ['replacement', 12, 36],
    ],
  )
  snapshot.replacements[0]!.instance = 'forged'
  expectEditorError('EDITOR_REPLACEMENT_INVALID', () => editorPreview(snapshot, 1))
  expectEditorError('EDITOR_REPLACEMENT_INVALID', () =>
    buildRevisionSnapshot(snapshot, { replacements: [], subtitles: [] }, assets),
  )
})
