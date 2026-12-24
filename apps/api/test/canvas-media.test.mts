import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CanvasError,
  captureVideoFrame,
  deriveAudioTrack,
  deriveTrimmedMedia,
  deleteCanvasNodes,
  frameIndexAt,
  lastVideoFrameIndex,
  offsetMilliseconds,
  parseCanvasDocument,
  selectionTimeline,
  trimFrameRange,
} from '../src/canvas/index.ts'
import type { CanvasDocument, CanvasErrorCode } from '../src/canvas/index.ts'
import {
  audioInput,
  frameInput,
  mediaDocument,
  mediaEntry,
  mediaNode,
  rawMediaDocument,
  trimInput,
  videoAssetReference,
} from './support/canvas-media-fixture.mts'

type Raw = Record<string, unknown>

function documentError(error: unknown): boolean {
  return error instanceof CanvasError && error.code === 'INVALID_CANVAS_DOCUMENT'
}

function expectInvalid(mutate: (doc: Raw) => void): void {
  const doc = rawMediaDocument()
  mutate(doc)
  assert.throws(() => parseCanvasDocument(doc), documentError)
}

function expectCode(run: () => unknown, code: CanvasErrorCode): void {
  assert.throws(run, (error: unknown) => error instanceof CanvasError && error.code === code)
}

function edgeFixture(extra: Record<string, unknown>): Record<string, unknown> {
  return { id: 'edge-new', fromPortId: 'out', toPortId: 'in', ...extra }
}

test('媒体节点端口与类型校验，拒绝错误连线、自连、重复和配置互通', () => {
  const original = mediaDocument()
  const parsed = parseCanvasDocument(JSON.parse(JSON.stringify(original)) as unknown)
  assert.deepEqual(parsed, original)

  expectInvalid((doc) => {
    ;(doc.edges as Raw[]).push(edgeFixture({ fromNodeId: 'audio-1', toNodeId: 'image-1' }))
  })
  expectInvalid((doc) => {
    ;(doc.edges as Raw[]).push(edgeFixture({ fromNodeId: 'image-1', toNodeId: 'audio-1' }))
  })
  expectInvalid((doc) => {
    ;(doc.edges as Raw[]).push(edgeFixture({ fromNodeId: 'audio-1', toNodeId: 'video-1' }))
  })
  expectInvalid((doc) => {
    ;(doc.edges as Raw[]).push(edgeFixture({ fromNodeId: 'video-1', toNodeId: 'text-1' }))
  })
  expectInvalid((doc) => {
    ;(doc.edges as Raw[]).push(edgeFixture({ fromNodeId: 'video-1', toNodeId: 'video-1' }))
  })
  expectInvalid((doc) => {
    ;(doc.edges as Raw[]).push(edgeFixture({ fromNodeId: 'video-1', toNodeId: 'audio-1' }))
  })
  expectInvalid((doc) => {
    ;(doc.edges as Raw[]).push(edgeFixture({ fromNodeId: 'config-1', toNodeId: 'config-1' }))
  })
  expectInvalid((doc) => {
    const audio = (doc.nodes as Raw[])[1]!
    audio.ports = [
      { id: 'in', direction: 'input', mediaType: 'image' },
      { id: 'out', direction: 'output', mediaType: 'image' },
    ]
  })
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[1]!.metadata = {
      storageKey: 'audio:two',
      status: 'success',
      mimeType: 'video/mp4',
    }
  })
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[1]!.metadata = { storageKey: 'video:one', status: 'success' }
  })
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[1]!.metadata = {
      storageKey: 'audio:two',
      status: 'success',
      mimeType: 'not-a-mime',
    }
  })
  const withValid = rawMediaDocument()
  ;(withValid.edges as Raw[]).push(
    edgeFixture({ id: 'edge-video-image', fromNodeId: 'video-1', toNodeId: 'image-1' }),
  )
  ;(withValid.edges as Raw[]).push(
    edgeFixture({ id: 'edge-config-image', fromNodeId: 'config-1', toNodeId: 'image-1' }),
  )
  assert.equal(parseCanvasDocument(withValid).edges.length, 5)
})

test('删除节点保留其余节点仍在使用的原片与素材引用，清理失用媒体', () => {
  const original = mediaDocument()
  const first = deleteCanvasNodes(original, ['video-1'])
  assert.deepEqual(first.deletedNodeIds, ['video-1'])
  assert.deepEqual(first.deletedEdgeIds.sort(), ['edge-video-audio', 'edge-video-frame'])
  assert.equal(
    first.document.nodes.some((node) => node.id === 'video-1'),
    false,
  )
  assert.ok(first.document.media.some((entry) => entry.storageKey === 'video:one'))
  assert.deepEqual(first.deletedMediaKeys, [])
  assert.ok(first.protectedMediaKeys.includes('video:one'))
  assert.ok(first.protectedAssetReferences.includes('ref_video'))
  assert.deepEqual(first.releasedAssetReferences, [])
  assert.equal(
    first.document.nodes.find((node) => node.id === 'audio-1')?.metadata.sourceStorageKey,
    'video:one',
  )
  assert.deepEqual(original, mediaDocument())

  const second = deleteCanvasNodes(original, ['audio-1'])
  assert.deepEqual(second.deletedNodeIds, ['audio-1'])
  assert.deepEqual(second.deletedEdgeIds, ['edge-video-audio'])
  assert.deepEqual(second.deletedMediaKeys, ['audio:two'])
  assert.ok(second.protectedMediaKeys.includes('video:one'))
  assert.ok(second.protectedAssetReferences.includes('ref_video'))

  const allVideoRefs = deleteCanvasNodes(original, ['video-1', 'audio-1', 'frame-1'])
  assert.deepEqual(allVideoRefs.deletedMediaKeys.sort(), ['audio:two', 'image:frame', 'video:one'])
  assert.deepEqual(allVideoRefs.protectedMediaKeys, [])
  assert.deepEqual(allVideoRefs.releasedAssetReferences, ['ref_video'])

  expectCode(() => deleteCanvasNodes(original, ['missing']), 'INVALID_CANVAS_DOCUMENT')
})

test('分离音轨生成新音频节点与来源连线，保留原片和引用', () => {
  const original = mediaDocument()
  const result = deriveAudioTrack(
    original,
    audioInput({
      nodeId: 'audio-extract',
      edgeId: 'edge-audio-extract',
      title: 'cuts.mp4 音频.wav',
      media: mediaEntry('audio:extract', 'projects/prj/files/audio_extract.wav', 'audio/wav', 64000, '5'),
    }),
  )
  assert.equal(result.document.nodes.length, original.nodes.length + 1)
  assert.equal(result.document.edges.length, original.edges.length + 1)
  assert.equal(result.document.media.length, original.media.length + 1)
  const node = result.document.nodes.find((entry) => entry.id === 'audio-extract')
  assert.equal(node?.type, 'audio')
  assert.deepEqual(node?.ports, [
    { id: 'in', direction: 'input', mediaType: 'audio' },
    { id: 'out', direction: 'output', mediaType: 'audio' },
  ])
  assert.equal(node?.metadata.storageKey, 'audio:extract')
  assert.equal(node?.metadata.sourceNodeId, 'video-1')
  assert.equal(node?.metadata.sourceStorageKey, 'video:one')
  assert.deepEqual(node?.metadata.assetReference, videoAssetReference)
  const edge = result.document.edges.find((entry) => entry.id === 'edge-audio-extract')
  assert.deepEqual(edge, {
    id: 'edge-audio-extract',
    fromNodeId: 'video-1',
    fromPortId: 'out',
    toNodeId: 'audio-extract',
    toPortId: 'in',
  })
  assert.deepEqual(parseCanvasDocument(result.document), result.document)
  assert.deepEqual(original, mediaDocument())

  expectCode(
    () => deriveAudioTrack(original, audioInput({ sourceNodeId: 'image-1' })),
    'INVALID_CANVAS_DOCUMENT',
  )
  expectCode(() => deriveAudioTrack(original, audioInput({ nodeId: 'audio-1' })), 'INVALID_CANVAS_DOCUMENT')
  expectCode(
    () =>
      deriveAudioTrack(
        original,
        audioInput({ media: mediaEntry('video:bad', 'projects/prj/files/bad.mp4', 'video/mp4', 1) }),
      ),
    'INVALID_CANVAS_DOCUMENT',
  )
})

function expectTrimFrameRanges(): void {
  assert.deepEqual(trimFrameRange(0.5, 1.5, 30), {
    fps: 30,
    firstFrame: 15,
    endFrameExclusive: 45,
    lastFrame: 44,
    frameCount: 30,
  })
  assert.deepEqual(trimFrameRange(0.51, 1.49, 30), {
    fps: 30,
    firstFrame: 16,
    endFrameExclusive: 45,
    lastFrame: 44,
    frameCount: 29,
  })
}

function assertAudioTrim(audio: ReturnType<typeof deriveTrimmedMedia>): void {
  const node = audio.document.nodes.find((entry) => entry.id === 'audio-trim')
  assert.ok(node)
  assert.equal(node.type, 'audio')
  assert.deepEqual(node.metadata.trim, { start: 0.5, end: 1.5 })
  assert.equal(node.metadata.durationMs, 1000)
  assert.equal(node.metadata.derivedKind, 'audio-trim')
  assert.equal(node.metadata.sourceStorageKey, 'audio:two')
  assert.deepEqual(node.metadata.assetReference, videoAssetReference)
  const edge = audio.document.edges.find((entry) => entry.id === 'edge-audio-trim')
  assert.equal(edge?.fromNodeId, 'audio-1')
  assert.ok(audio.document.nodes.some((entry) => entry.id === 'audio-1'))
}

function assertVideoTrim(video: ReturnType<typeof deriveTrimmedMedia>): void {
  const node = video.document.nodes.find((entry) => entry.id === 'video-trim')
  assert.ok(node)
  assert.equal(node.type, 'video')
  assert.deepEqual(node.metadata.trim, { start: 0.5, end: 1.5 })
  assert.deepEqual(node.metadata.frameRange, {
    fps: 30,
    firstFrame: 15,
    endFrameExclusive: 45,
    lastFrame: 44,
    frameCount: 30,
  })
  assert.ok(video.document.media.some((entry) => entry.storageKey === 'video:one'))
}

test('音视频裁剪生成派生节点并保留原片，CFR30 0.50～1.50 为帧 15～44', () => {
  const original = mediaDocument()
  expectTrimFrameRanges()
  const audio = deriveTrimmedMedia(
    original,
    trimInput({
      nodeId: 'audio-trim',
      edgeId: 'edge-audio-trim',
      title: 'cuts.mp4 音频 截取.wav',
      media: mediaEntry('audio:trim', 'projects/prj/files/audio_trim.wav', 'audio/wav', 32000, '6'),
    }),
  )
  assertAudioTrim(audio)
  const video = deriveTrimmedMedia(
    original,
    trimInput({
      kind: 'video',
      sourceNodeId: 'video-1',
      nodeId: 'video-trim',
      edgeId: 'edge-video-trim',
      title: 'cuts.mp4 截取.mp4',
      media: mediaEntry('video:trim', 'projects/prj/files/video_trim.mp4', 'video/mp4', 120000, '7'),
      fps: 30,
    }),
  )
  assertVideoTrim(video)
  assert.deepEqual(original, mediaDocument())

  for (const trim of [
    { start: 0.5, end: 0.9 },
    { start: -0.1, end: 1 },
    { start: 0.5, end: 2.5 },
    { start: 1.5, end: 0.5 },
  ]) {
    expectCode(() => deriveTrimmedMedia(original, trimInput({ trim })), 'INVALID_CANVAS_DOCUMENT')
  }
})

function assertFirstFrame(first: ReturnType<typeof captureVideoFrame>): void {
  const node = first.document.nodes.find((entry) => entry.id === 'frame-first')
  assert.ok(node)
  assert.equal(node.type, 'image')
  assert.equal(node.metadata.framePosition, 'first')
  assert.equal(node.metadata.frameIndex, 0)
  assert.equal(node.metadata.timeSeconds, 0)
  assert.deepEqual(node.metadata.assetReference, videoAssetReference)
  const edge = first.document.edges.find((entry) => entry.id === 'edge-frame-first')
  assert.equal(edge?.toNodeId, 'frame-first')
  assert.ok(first.document.nodes.some((entry) => entry.id === 'video-1'))
  assert.ok(first.document.media.some((entry) => entry.storageKey === 'video:one'))
}

function assertOtherFrames(
  current: ReturnType<typeof captureVideoFrame>,
  last: ReturnType<typeof captureVideoFrame>,
): void {
  const currentNode = current.document.nodes.find((entry) => entry.id === 'frame-current')
  assert.equal(currentNode?.metadata.frameIndex, 18)
  assert.equal(currentNode?.metadata.timeSeconds, 0.75)
  const lastNode = last.document.nodes.find((entry) => entry.id === 'frame-last')
  assert.equal(lastNode?.metadata.frameIndex, 59)
  assert.equal(lastNode?.metadata.timeSeconds, 1.999)
  assert.equal(frameIndexAt(0.75, 25), 18)
  assert.equal(frameIndexAt(0.799, 25), 19)
  assert.equal(lastVideoFrameIndex(25, 0.8), 19)
}

test('取帧生成图片节点与来源连线，首尾与当前帧索引正确', () => {
  const original = mediaDocument()
  const first = captureVideoFrame(
    original,
    frameInput({
      nodeId: 'frame-first',
      edgeId: 'edge-frame-first',
      title: 'cuts.mp4 首帧',
      media: mediaEntry('image:first', 'projects/prj/files/frame_first.png', 'image/png', 1000, '8'),
      currentTime: 0.75,
    }),
  )
  assertFirstFrame(first)
  const current = captureVideoFrame(
    original,
    frameInput({
      nodeId: 'frame-current',
      edgeId: 'edge-frame-current',
      title: 'cuts.mp4 当前帧',
      media: mediaEntry('image:current', 'projects/prj/files/frame_current.png', 'image/png', 1000, '9'),
      frame: 'current',
      fps: 25,
      currentTime: 0.75,
    }),
  )
  const last = captureVideoFrame(
    original,
    frameInput({
      nodeId: 'frame-last',
      edgeId: 'edge-frame-last',
      title: 'cuts.mp4 尾帧',
      media: mediaEntry('image:last', 'projects/prj/files/frame_last.png', 'image/png', 1000, 'a'),
      frame: 'last',
      currentTime: 0.5,
    }),
  )
  assertOtherFrames(current, last)
  assert.deepEqual(original, mediaDocument())

  expectCode(
    () => captureVideoFrame(original, frameInput({ sourceNodeId: 'audio-1' })),
    'INVALID_CANVAS_DOCUMENT',
  )
  expectCode(
    () =>
      captureVideoFrame(
        original,
        frameInput({
          media: mediaEntry('audio:badframe', 'projects/prj/files/frame_bad.wav', 'audio/wav', 1),
        }),
      ),
    'INVALID_CANVAS_DOCUMENT',
  )
})

test('选区时间线换算帧区间、音频采样与字幕，并计算音画偏移', () => {
  const timeline = selectionTimeline({
    start: 0.5,
    end: 1.5,
    fps: 30,
    duration: 2,
    audioSampleRate: 48000,
    subtitles: [
      { start: 0.25, end: 0.9, text: '第一句' },
      { start: 0.95, end: 1.8, text: '第二句' },
      { start: 1.6, end: 1.9, text: '第三句' },
    ],
  })
  assert.deepEqual(timeline.frameRange, {
    fps: 30,
    firstFrame: 15,
    endFrameExclusive: 45,
    lastFrame: 44,
    frameCount: 30,
  })
  assert.deepEqual(timeline.audioWindow, {
    startSample: 24000,
    endSample: 72000,
    sampleCount: 48000,
    durationMs: 1000,
  })
  assert.deepEqual(timeline.subtitles, [
    { start: 0, end: 0.4, duration: 0.4, text: '第一句' },
    { start: 0.45, end: 1, duration: 0.55, text: '第二句' },
  ])
  assert.equal(offsetMilliseconds(-69, 16000), -4.31)
  assert.equal(offsetMilliseconds(32, 16000), 2)
  expectCode(
    () => selectionTimeline({ start: 1.5, end: 1.5, fps: 30, duration: 2, audioSampleRate: 48000 }),
    'INVALID_CANVAS_DOCUMENT',
  )
})

test('画布文档可以保存包含派生节点和新媒体的完整结构', () => {
  const withNode = mediaDocument()
  withNode.nodes.push(
    mediaNode('audio-new', 'audio', '新音频', 'audio:new', {
      mimeType: 'audio/wav',
      bytes: 1000,
      sourceNodeId: 'video-1',
      sourceStorageKey: 'video:one',
    }),
  )
  withNode.media.push(mediaEntry('audio:new', 'projects/prj/files/new.wav', 'audio/wav', 1000))
  withNode.edges.push({
    id: 'edge-new-audio',
    fromNodeId: 'video-1',
    fromPortId: 'out',
    toNodeId: 'audio-new',
    toPortId: 'in',
  })
  const doc = parseCanvasDocument(withNode) as CanvasDocument
  assert.equal(doc.nodes.length, 7)
  assert.equal(doc.edges.length, 4)
  assert.equal(doc.media.length, 5)
})
