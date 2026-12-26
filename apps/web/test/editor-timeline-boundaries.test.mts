import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  activeReplacementAt,
  activeSubtitleAt,
  draftFromSnapshot,
  frameAtTime,
  replacementAssetChange,
  savePayloadOf,
} from '../lib/editor-model.ts'
import type { EditorSnapshot } from '../lib/editor-types.ts'

const video = {
  assetId: 'ast_clip',
  versionId: 'av_clip_1',
  name: '替换视频',
  kind: 'video' as const,
  contentType: 'video/mp4',
  fileName: 'clip.mp4',
  sha256: 'd'.repeat(64),
  byteSize: 80,
}

function publishedSeconds(frame: number, fps: number): number {
  return Math.round((frame / fps) * 1_000_000) / 1_000_000
}

function boundarySnapshot(): EditorSnapshot {
  return {
    formatVersion: 1,
    source: {
      nodeId: 'video-main',
      asset: {
        ...video,
        assetId: 'ast_source',
        versionId: 'av_source',
        name: '源视频',
        fileName: 'source.mp4',
      },
      width: 1080,
      height: 1920,
      fps: 30,
      frameCount: 60,
    },
    audio: {
      trackId: 'audio-original',
      source: 'original',
      assetId: 'ast_source',
      versionId: 'av_source',
      fileName: 'source.mp4',
      preserved: true,
    },
    replacements: [
      {
        nodeId: 'video-main',
        instance: 'main',
        fromFrame: 0,
        toFrame: 4,
        asset: video,
        sourceIn: 3,
        sourceFrames: 12,
        endMode: 'hold',
      },
    ],
    subtitles: [
      { id: 'sub_early', fromFrame: 0, toFrame: 4, text: '替换段' },
      { id: 'sub_next', fromFrame: 4, toFrame: 10, text: '下一段字幕' },
    ],
  }
}

test('时间线公布的起始时刻回帧后仍落在该帧，相邻轨道不会串到上一帧', () => {
  assert.equal(frameAtTime(0, 30, 60), 0)
  assert.equal(frameAtTime(0.99, 30, 60), 29)
  assert.equal(frameAtTime(1, 30, 60), 30)
  assert.equal(frameAtTime(1.1, 30, 180), 33)
  assert.equal(frameAtTime(99, 30, 60), 59)
  assert.equal(frameAtTime(Number.NaN, 30, 60), 0)
  for (const fps of [24, 29.97, 30, 60]) {
    for (let frame = 0; frame < 120; frame += 1) {
      assert.equal(frameAtTime(publishedSeconds(frame, fps), fps, 1_000), frame)
      const next = publishedSeconds(frame + 1, fps)
      assert.equal(frameAtTime(next - 0.000001, fps, 1_000), frame)
      const mid = (publishedSeconds(frame, fps) + next) / 2
      assert.equal(frameAtTime(mid, fps, 1_000), frame)
    }
  }
  const snapshot = boundarySnapshot()
  const atNextStart = frameAtTime(publishedSeconds(4, 30), 30, 60)
  assert.equal(atNextStart, 4)
  assert.equal(activeReplacementAt(snapshot, atNextStart), undefined)
  assert.equal(activeSubtitleAt(snapshot, atNextStart)?.id, 'sub_next')
  const insideReplacement = frameAtTime(publishedSeconds(3, 30), 30, 60)
  assert.equal(activeReplacementAt(snapshot, insideReplacement)?.asset.assetId, 'ast_clip')
  assert.equal(activeSubtitleAt(snapshot, insideReplacement)?.id, 'sub_early')
})

test('另存修订时保留视频替换入点，改字幕不丢选段，更换素材才清除入点', () => {
  const snapshot = boundarySnapshot()
  const draft = draftFromSnapshot(snapshot)
  const subtitle = draft.subtitles.find((row) => row.id === 'sub_next')
  assert.ok(subtitle)
  subtitle.text = '改后的下一段'
  assert.deepEqual(savePayloadOf(2, draft).replacements, [
    {
      fromFrame: 0,
      toFrame: 4,
      assetId: 'ast_clip',
      versionId: 'av_clip_1',
      sourceIn: 3,
      sourceFrames: 12,
      endMode: 'hold',
    },
  ])
  assert.deepEqual(
    savePayloadOf(2, draft).subtitles.map((row) => row.text),
    ['替换段', '改后的下一段'],
  )
  const row = draft.replacements[0]
  assert.ok(row)
  const cleared = { ...row, ...replacementAssetChange(row, { id: 'ast_img', versionId: 'av_img' }) }
  assert.equal(cleared.timing, undefined)
  assert.deepEqual(savePayloadOf(2, { ...draft, replacements: [cleared] }).replacements, [
    { fromFrame: 0, toFrame: 4, assetId: 'ast_img', versionId: 'av_img' },
  ])
  const nextVersion = { ...row, ...replacementAssetChange(row, { id: row.assetId, versionId: 'av_clip_2' }) }
  assert.equal(nextVersion.timing, undefined)
  const kept = { ...row, ...replacementAssetChange(row, { id: row.assetId, versionId: row.versionId }) }
  assert.deepEqual(savePayloadOf(2, { ...draft, replacements: [kept] }).replacements[0], {
    fromFrame: 0,
    toFrame: 4,
    assetId: 'ast_clip',
    versionId: 'av_clip_1',
    sourceIn: 3,
    sourceFrames: 12,
    endMode: 'hold',
  })
})
