import assert from 'node:assert/strict'
import { test } from 'node:test'
import { studioEditorSubtitles } from '../src/book-creation-enroll-subtitles.ts'
import { buildInitialSnapshot } from '../src/editor/timeline.ts'
import type { EditorAssetRef } from '../src/editor/types.ts'

const sourceAsset: EditorAssetRef = {
  assetId: 'ast_enroll_caption',
  versionId: 'av_enroll_caption_1',
  name: '合成图书成片',
  kind: 'video',
  contentType: 'video/mp4',
  fileName: 'film.mp4',
  sha256: 'a'.repeat(64),
  byteSize: 1024,
}

test('CY-015 源帧与成片帧率一致时保留原字幕帧区间', () => {
  const subtitles = studioEditorSubtitles({
    captions: [
      { from: 0, to: 180, text: '今天天气很好。' },
      { from: 180, to: 252, text: '今天天气很好。' },
    ],
    sourceFps: 30,
    targetFps: 30,
    frameCount: 252,
  })
  assert.deepEqual(subtitles, [
    { fromFrame: 0, toFrame: 180, text: '今天天气很好。' },
    { fromFrame: 180, toFrame: 252, text: '今天天气很好。' },
  ])
})

test('CY-015 帧率不同时只按目标与源帧率比例转换字幕帧并四舍五入', () => {
  const lower = studioEditorSubtitles({
    captions: [
      { from: 0, to: 180, text: '第一句' },
      { from: 180, to: 252, text: '第二句' },
    ],
    sourceFps: 30,
    targetFps: 24,
    frameCount: 202,
  })
  assert.deepEqual(lower, [
    { fromFrame: 0, toFrame: 144, text: '第一句' },
    { fromFrame: 144, toFrame: 202, text: '第二句' },
  ])

  const higher = studioEditorSubtitles({
    captions: [
      { from: 0, to: 180, text: '第一句' },
      { from: 180, to: 252, text: '第二句' },
    ],
    sourceFps: 30,
    targetFps: 60,
    frameCount: 504,
  })
  assert.deepEqual(higher, [
    { fromFrame: 0, toFrame: 360, text: '第一句' },
    { fromFrame: 360, toFrame: 504, text: '第二句' },
  ])
})

test('CY-015 转换后越界帧裁剪到成片范围且不虚构空区间', () => {
  const clipped = studioEditorSubtitles({
    captions: [
      { from: -10, to: 20, text: '开头越界' },
      { from: 80, to: 130, text: '结尾越界' },
      { from: 100, to: 140, text: '完全越界' },
      { from: 150, to: 160, text: '更远越界' },
    ],
    sourceFps: 30,
    targetFps: 30,
    frameCount: 100,
  })
  assert.deepEqual(clipped, [
    { fromFrame: 0, toFrame: 20, text: '开头越界' },
    { fromFrame: 80, toFrame: 100, text: '结尾越界' },
  ])

  assert.deepEqual(
    studioEditorSubtitles({
      captions: [
        { from: 252, to: 300, text: '结束边界' },
        { from: 300, to: 360, text: '全在片尾之后' },
      ],
      sourceFps: 30,
      targetFps: 30,
      frameCount: 252,
    }),
    [],
  )
  assert.deepEqual(
    studioEditorSubtitles({
      captions: [
        { from: 30, to: 30, text: '零长度' },
        { from: 80, to: 70, text: '起止倒序' },
        { from: 10, to: 20, text: '有效字幕' },
      ],
      sourceFps: 30,
      targetFps: 30,
      frameCount: 100,
    }),
    [{ fromFrame: 10, toFrame: 20, text: '有效字幕' }],
  )
})

test('CY-015 帧率比例转换后仍受编辑器字幕条数与单条长度限制', () => {
  const captions = Array.from({ length: 205 }, (_, index) => ({
    from: index * 2,
    to: index * 2 + 2,
    text: index === 0 ? '长'.repeat(600) : `第${index}句`,
  }))
  const subtitles = studioEditorSubtitles({
    captions,
    sourceFps: 30,
    targetFps: 30,
    frameCount: 500,
  })
  assert.equal(subtitles.length, 200)
  assert.equal(subtitles[0]?.text.length, 500)
  assert.deepEqual(subtitles[199], { fromFrame: 398, toFrame: 400, text: '第199句' })
  const snapshot = buildInitialSnapshot(
    {
      width: 1080,
      height: 1920,
      fps: 30,
      frameCount: 500,
      subtitles,
    },
    sourceAsset,
  )
  assert.equal(snapshot.subtitles.length, 200)
  assert.equal(snapshot.subtitles[0]?.toFrame, 2)
  assert.ok(snapshot.subtitles.every((subtitle) => subtitle.toFrame <= 500))
})
