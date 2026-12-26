import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  dragTrimRange,
  frameIndexAt,
  lastVideoFrameIndex,
  normalizeTrimRange,
  offsetMilliseconds,
  selectionTimeline,
  trimFrameRange,
  validateTrimInput,
} from '../app/ic-003/media-lab/timing.ts'
import { maskPixelCount, toNaturalPoint } from '../app/ic-003/media-lab/mask-math.ts'
import { inspectPcmWav, slicePcmWav } from '../app/ic-003/media-lab/wav.ts'
import {
  WAVEFORM_BAR_COUNT,
  activeWaveform,
  peaksFromChannels,
  waveformSourceKey,
  type WaveformState,
} from '../app/ic-003/media-lab/waveform.ts'
import { FRAME_MARKER_LAYOUT, decodeFrameMarker } from '../app/ic-003/media-lab/frame-marker.ts'

function pcmWav(samples: readonly number[], sampleRate = 1000): ArrayBuffer {
  const data = new ArrayBuffer(samples.length * 2)
  const view = new DataView(data)
  samples.forEach((value, index) => view.setInt16(index * 2, value, true))
  const buffer = new ArrayBuffer(44 + data.byteLength)
  const out = new DataView(buffer)
  const writeText = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) out.setUint8(offset + i, text.charCodeAt(i))
  }
  writeText(0, 'RIFF')
  out.setUint32(4, 36 + data.byteLength, true)
  writeText(8, 'WAVE')
  writeText(12, 'fmt ')
  out.setUint32(16, 16, true)
  out.setUint16(20, 1, true)
  out.setUint16(22, 1, true)
  out.setUint32(24, sampleRate, true)
  out.setUint32(28, sampleRate * 2, true)
  out.setUint16(32, 2, true)
  out.setUint16(34, 16, true)
  writeText(36, 'data')
  out.setUint32(40, data.byteLength, true)
  new Uint8Array(buffer, 44).set(new Uint8Array(data))
  return buffer
}

function markerPixels(frame: number): Uint8ClampedArray {
  const { width, height, cellStartX, cellStepX, cellY, cellSize } = FRAME_MARKER_LAYOUT
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 40
    pixels[i + 1] = 60
    pixels[i + 2] = 90
    pixels[i + 3] = 255
  }
  const bits = [1, 0]
  for (let bit = 5; bit >= 0; bit -= 1) bits.push((frame >> bit) & 1)
  bits.forEach((bit, cell) => {
    const luma = bit === 1 ? 245 : 20
    for (let y = cellY; y < cellY + cellSize; y += 1) {
      for (let x = cellStartX + cell * cellStepX; x < cellStartX + cell * cellStepX + cellSize; x += 1) {
        const index = (y * width + x) * 4
        pixels[index] = luma
        pixels[index + 1] = luma
        pixels[index + 2] = luma
      }
    }
  })
  return pixels
}

test('帧区间与取帧语义：CFR30 0.50～1.50 为 15～44，CFR25 0.750 为 18', () => {
  assert.deepEqual(trimFrameRange(0.5, 1.5, 30, 2), {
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
  assert.equal(frameIndexAt(0.75, 25), 18)
  assert.equal(frameIndexAt(0.799, 25), 19)
  assert.equal(frameIndexAt(2, 30, 2), 59)
  assert.equal(lastVideoFrameIndex(25, 0.8), 19)
  assert.equal(lastVideoFrameIndex(30, 2), 59)
  assert.throws(() => trimFrameRange(0.5, 0.5, 30), /时长|区间|时间/)
})

test('裁剪时间输入严格校验非法范围并保留原选区', () => {
  assert.deepEqual(validateTrimInput({ start: 0.5, end: 1.5 }, 'start', '0.50', 3.2), {
    ok: true,
    range: { start: 0.5, end: 1.5 },
  })
  assert.deepEqual(validateTrimInput({ start: 0.5, end: 1.5 }, 'end', '2.00', 3.2), {
    ok: true,
    range: { start: 0.5, end: 2 },
  })
  const cases: readonly [string, 'start' | 'end', string, RegExp][] = [
    ['', 'end', '3.2', /有限数字/],
    ['x', 'start', '3.2', /有限数字/],
    ['Infinity', 'end', '3.2', /有限数字/],
    ['-0.1', 'start', '3.2', /不能为负/],
    ['1.5', 'start', '3.2', /必须早于结束时间/],
    ['3.5', 'end', '3.2', /不能超过媒体时长/],
    ['1.2', 'start', '3.2', /至少 0\.50 秒/],
    ['0.8', 'end', '3.2', /至少 0\.50 秒/],
  ]
  for (const [raw, field, duration, pattern] of cases) {
    const result = validateTrimInput({ start: 0.5, end: 1.5 }, field, raw, Number(duration))
    assert.equal(result.ok, false, `${field}=${raw}`)
    if (!result.ok) assert.match(result.reason, pattern)
  }
  const tooShort = validateTrimInput({ start: 0, end: 0.4 }, 'end', '0.40', 0.4)
  assert.deepEqual(tooShort, { ok: true, range: { start: 0, end: 0.4 } })
})

test('选区时间线裁剪字幕并计算音画偏移', () => {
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
  assert.equal(timeline.frameRange.firstFrame, 15)
  assert.equal(timeline.frameRange.lastFrame, 44)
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
})

test('蒙版坐标按显示缩放反算到原图像素，并统计有效蒙版像素', () => {
  const rect = { left: 100, top: 50, width: 400, height: 240 }
  assert.deepEqual(toNaturalPoint(rect, 200, 120, 180, 120), { x: 40, y: 35 })
  assert.deepEqual(toNaturalPoint(rect, 200, 120, 500, 290), { x: 200, y: 120 })
  const data = new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 1, 0, 0, 0, 0])
  assert.equal(maskPixelCount(data), 2)
})

test('WAV 解析与切片按采样精确截取，保留 16-bit PCM 头信息', () => {
  const source = pcmWav([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  const info = inspectPcmWav(source)
  assert.deepEqual(info, {
    sampleRate: 1000,
    channels: 1,
    bitsPerSample: 16,
    dataOffset: 44,
    dataBytes: 20,
    totalFrames: 10,
  })
  const sliced = slicePcmWav(source, 0.002, 0.006)
  assert.equal(sliced.startSample, 2)
  assert.equal(sliced.endSample, 6)
  assert.equal(sliced.sampleCount, 4)
  assert.equal(sliced.wav.byteLength, 44 + 8)
  assert.equal(sliced.durationSeconds, 0.004)
  const view = new DataView(sliced.wav)
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => view.getInt16(44 + i * 2, true)),
    [2, 3, 4, 5],
  )
  assert.throws(() => slicePcmWav(source, 0.006, 0.002), /范围|时间/)
  assert.throws(() => slicePcmWav(source, 0.002, 0.02), /范围|时长/)
})

test('波形峰值归一化并保证最小高度，切换来源立即丢弃旧波形', () => {
  const channels = [new Float32Array(128)]
  for (let i = 0; i < 128; i += 1) channels[0]![i] = i < 64 ? 0.125 : 0.5
  const peaks = peaksFromChannels(channels, 4)
  assert.equal(peaks.length, 4)
  assert.equal(WAVEFORM_BAR_COUNT, 64)
  assert.ok(Math.abs(peaks[0]! - 0.25) < 1e-6)
  assert.equal(peaks[3], 1)
  const silent = peaksFromChannels([new Float32Array(128)], 4)
  assert.deepEqual(silent, [0.12, 0.12, 0.12, 0.12])
  const keyA = waveformSourceKey('/a.wav', 'audio:a')
  const keyB = waveformSourceKey('/b.wav', 'audio:b')
  const state: WaveformState = { key: keyA, status: 'ready', peaks, duration: 2 }
  assert.equal(activeWaveform(state, keyA).peaks, peaks)
  const switched = activeWaveform(state, keyB)
  assert.equal(switched.key, keyB)
  assert.equal(switched.status, 'loading')
  assert.equal(switched.peaks, null)
  assert.equal('peaks' in activeWaveform({ key: '', status: 'idle', peaks: null, duration: null }, ''), true)
})

test('合成帧标记按像素解码版本位与帧号，错误标记拒绝猜测', () => {
  const decoded15 = decodeFrameMarker(FRAME_MARKER_LAYOUT.width, FRAME_MARKER_LAYOUT.height, markerPixels(15))
  assert.deepEqual(decoded15, { ok: true, frameIndex: 15 })
  assert.deepEqual(
    decodeFrameMarker(FRAME_MARKER_LAYOUT.width, FRAME_MARKER_LAYOUT.height, markerPixels(44)),
    { ok: true, frameIndex: 44 },
  )
  const wrongMarker = markerPixels(15)
  const cellX =
    FRAME_MARKER_LAYOUT.cellStartX +
    FRAME_MARKER_LAYOUT.cellStepX +
    Math.floor(FRAME_MARKER_LAYOUT.cellSize / 2)
  const cellY = FRAME_MARKER_LAYOUT.cellY + Math.floor(FRAME_MARKER_LAYOUT.cellSize / 2)
  const offset = (cellY * FRAME_MARKER_LAYOUT.width + cellX) * 4
  wrongMarker[offset] = 250
  wrongMarker[offset + 1] = 250
  wrongMarker[offset + 2] = 250
  assert.equal(
    decodeFrameMarker(FRAME_MARKER_LAYOUT.width, FRAME_MARKER_LAYOUT.height, wrongMarker).ok,
    false,
  )
  assert.equal(decodeFrameMarker(160, 90, new Uint8ClampedArray(160 * 90 * 4)).ok, false)
})

test('百分秒边界按十进制进位，裁剪帧和采样不被收短', () => {
  const typed = validateTrimInput({ start: 0.5, end: 1.5 }, 'end', '1.005', 3.2)
  assert.deepEqual(typed, { ok: true, range: { start: 0.5, end: 1.01 } })
  assert.equal(trimFrameRange(0.5, 1.01, 30, 3.2).lastFrame, 30)
  assert.equal(trimFrameRange(0.5, 1.01, 30, 3.2).frameCount, 16)

  const half = validateTrimInput({ start: 0, end: 1 }, 'end', '0.575', 3.2)
  assert.deepEqual(half, { ok: true, range: { start: 0, end: 0.58 } })
  const stable = validateTrimInput({ start: 0.5, end: 1.5 }, 'end', '1.004', 3.2)
  assert.deepEqual(stable, { ok: true, range: { start: 0.5, end: 1 } })
  const kept = validateTrimInput({ start: 0.5, end: 1.5 }, 'end', '2.00', 3.2)
  assert.deepEqual(kept, { ok: true, range: { start: 0.5, end: 2 } })

  assert.deepEqual(normalizeTrimRange(3.2, { start: 0.5, end: 1.005 }), { start: 0.5, end: 1.01 })
  const dragged = dragTrimRange('end', {
    originStart: 0.5,
    originEnd: 1,
    delta: 0.005,
    duration: 3.2,
    minSpan: 0.5,
  })
  assert.equal(dragged.end, 1.01)
  assert.equal(dragged.start, 0.5)
  const held = dragTrimRange('end', {
    originStart: 0.5,
    originEnd: 1,
    delta: 0.004,
    duration: 3.2,
    minSpan: 0.5,
  })
  assert.equal(held.end, 1)

  const source = pcmWav(Array<number>(32000).fill(0), 16000)
  const sliced = slicePcmWav(source, 0.5, 1.01)
  assert.equal(sliced.sampleCount, 8160)
  assert.equal(sliced.durationSeconds, 0.51)
  const shortened = slicePcmWav(source, 0.5, 1)
  assert.equal(shortened.sampleCount, 8000)
})

test('毫秒尾数的原片在拖到尽头、平移和输入时都保留全部采样和最短选区', () => {
  const duration = 16080 / 16000
  const drag = { originStart: 0.5, originEnd: 1, delta: 3, duration, minSpan: 0.5 }
  const last = dragTrimRange('end', drag)
  assert.equal(last.seek, duration)
  assert.equal(last.end, duration)
  assert.equal(dragTrimRange('end', { ...drag, duration: 1.006 }).end, 1.006)
  const wav = pcmWav(Array<number>(16080).fill(0), 16000)
  assert.equal(slicePcmWav(wav, 0, last.end).sampleCount, 16080)
  const moved = dragTrimRange('move', drag)
  assert.equal(moved.end, duration)
  assert.ok(Math.abs(moved.end - moved.start - 0.5) < 1e-9)
  const trimmed = dragTrimRange('start', { ...drag, originEnd: duration })
  assert.ok(trimmed.end - trimmed.start >= 0.5 - 1e-9)
  assert.deepEqual(normalizeTrimRange(duration, moved), { start: moved.start, end: duration })
  const full = { start: 0, end: duration }
  assert.deepEqual(validateTrimInput(full, 'end', '1.005', duration), { ok: true, range: full })
  assert.equal(validateTrimInput(full, 'end', '1.006', duration).ok, false)
  assert.deepEqual(normalizeTrimRange(0.405, full), { start: 0, end: 0.405 })
})

test('裁剪后不足一毫秒的字幕若起止显示时间重合则不输出', () => {
  const timeline = selectionTimeline({
    start: 0,
    end: 1,
    fps: 30,
    duration: 1,
    audioSampleRate: 16000,
    subtitles: [
      { start: 0.0001, end: 0.0004, text: '重合' },
      { start: 0.0004, end: 0.0007, text: '有效' },
    ],
  })
  assert.deepEqual(timeline.subtitles, [{ start: 0, end: 0.001, duration: 0.001, text: '有效' }])
})
