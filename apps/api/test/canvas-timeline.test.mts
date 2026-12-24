import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CanvasError, offsetMilliseconds, selectionTimeline } from '../src/canvas/index.ts'

function expectCode(run: () => unknown, code: string): void {
  assert.throws(run, (error: unknown) => error instanceof CanvasError && error.code === code)
}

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
