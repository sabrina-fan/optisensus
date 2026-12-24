import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CanvasError, captureVideoFrame } from '../src/canvas/index.ts'
import type { CanvasDocument, CanvasErrorCode } from '../src/canvas/index.ts'
import { frameInput, mediaDocument, mediaEntry } from './support/canvas-media-fixture.mts'

function expectCode(run: () => unknown, code: CanvasErrorCode): void {
  assert.throws(run, (error: unknown) => error instanceof CanvasError && error.code === code)
}

function expectFrameRejected(original: CanvasDocument, overrides: Parameters<typeof frameInput>[0]): void {
  const before = structuredClone(original)
  expectCode(() => captureVideoFrame(original, frameInput(overrides)), 'INVALID_CANVAS_DOCUMENT')
  assert.deepEqual(original, before)
}

test('取帧严格输出 PNG，无法定位的当前帧拒绝且不建空节点', () => {
  const original = mediaDocument()
  expectFrameRejected(original, {
    media: mediaEntry('image:jpeg', 'projects/prj/files/frame.jpeg', 'image/jpeg', 1000, 'b'),
  })
  expectFrameRejected(original, {
    media: mediaEntry('image:webp', 'projects/prj/files/frame.webp', 'image/webp', 1000, 'b'),
  })
  for (const currentTime of [Number.NaN, Number.POSITIVE_INFINITY, -0.01, 2, 2.5, 1.9995]) {
    expectFrameRejected(original, {
      frame: 'current',
      fps: 25,
      currentTime,
      nodeId: 'frame-unlocatable',
      edgeId: 'edge-frame-unlocatable',
      media: mediaEntry(
        'image:unlocatable',
        'projects/prj/files/frame_unlocatable.png',
        'image/png',
        1000,
        'c',
      ),
    })
  }
  expectFrameRejected(original, {
    frame: 'current',
    fps: 25,
    nodeId: 'frame-missing-time',
    edgeId: 'edge-frame-missing-time',
  })
  expectFrameRejected(original, {
    frame: 'current',
    fps: 25,
    currentTime: 0.9996,
    duration: 1,
    nodeId: 'frame-rounded-out',
    edgeId: 'edge-frame-rounded-out',
    media: mediaEntry('image:rounded', 'projects/prj/files/frame_rounded.png', 'image/png', 1000, 'd'),
  })
})

test('25fps 的 0.750 秒当前帧命中帧 18 并生成来源连线与 PNG 媒体', () => {
  const original = mediaDocument()
  const current = captureVideoFrame(
    original,
    frameInput({
      frame: 'current',
      fps: 25,
      currentTime: 0.75,
      nodeId: 'frame-25-18',
      edgeId: 'edge-frame-25-18',
      media: mediaEntry('image:25-18', 'projects/prj/files/frame_25_18.png', 'image/png', 1000, 'e'),
    }),
  )
  const node = current.document.nodes.find((entry) => entry.id === 'frame-25-18')
  assert.ok(node)
  assert.equal(node.type, 'image')
  assert.equal(node.metadata.frameIndex, 18)
  assert.equal(node.metadata.timeSeconds, 0.75)
  assert.equal(node.metadata.fps, 25)
  assert.equal(node.metadata.derivedKind, 'video-frame')
  const edge = current.document.edges.find((entry) => entry.id === 'edge-frame-25-18')
  assert.deepEqual(edge, {
    id: 'edge-frame-25-18',
    fromNodeId: 'video-1',
    fromPortId: 'out',
    toNodeId: 'frame-25-18',
    toPortId: 'in',
  })
  assert.deepEqual(node.ports, [
    { id: 'in', direction: 'input', mediaType: 'image' },
    { id: 'out', direction: 'output', mediaType: 'image' },
  ])
  assert.ok(current.document.media.some((entry) => entry.storageKey === 'image:25-18'))
  assert.deepEqual(original, mediaDocument())
})
