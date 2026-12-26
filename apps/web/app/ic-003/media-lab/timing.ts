const frameEpsilon = 1e-9

export type FrameRange = {
  fps: number
  firstFrame: number
  endFrameExclusive: number
  lastFrame: number
  frameCount: number
}

type SubtitleCue = {
  start: number
  end: number
  text: string
}

export type SelectionTimelineInput = {
  start: number
  end: number
  fps: number
  duration: number
  audioSampleRate: number
  subtitles?: readonly SubtitleCue[]
}

type TimelineSubtitle = {
  start: number
  end: number
  duration: number
  text: string
}

export type SelectionTimeline = {
  start: number
  end: number
  duration: number
  frameRange: FrameRange
  audioWindow: {
    startSample: number
    endSample: number
    sampleCount: number
    durationMs: number
  }
  subtitles: TimelineSubtitle[]
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label}必须是有限数字`)
  }
  return value
}

function positive(value: unknown, label: string): number {
  const number = finite(value, label)
  if (number <= 0) throw new Error(`${label}必须大于 0`)
  return number
}

function roundMillis(value: number): number {
  return Math.round(value * 1000) / 1000
}

export type TrimRangeValue = { start: number; end: number }

export type TrimInputResult = { ok: true; range: TrimRangeValue } | { ok: false; reason: string }

type DragInput = {
  originStart: number
  originEnd: number
  delta: number
  duration: number
  minSpan: number
}

type DragResult = { start: number; end: number; seek: number }

// 内部选点保留百分秒，拖到端点时保留原片精确时长和最短区间。
function trimTime(value: number, min: number, max: number): number {
  if (value <= min) return min
  if (value >= max) return max
  const scaled = value * 100
  return clamp(Math.round(scaled + Number.EPSILON * scaled) / 100, min, max)
}

export function normalizeTrimRange(duration: number, next: TrimRangeValue, minSpan = 0.5): TrimRangeValue {
  if (duration <= 0) return { start: 0, end: 0 }
  const span = Math.min(minSpan, duration)
  const start = trimTime(next.start, 0, duration - span)
  const end = trimTime(next.end, Math.min(duration, start + span), duration)
  return { start, end }
}

export function dragTrimRange(mode: 'start' | 'end' | 'move', input: DragInput): DragResult {
  const { originStart, originEnd, delta, duration, minSpan } = input
  if (mode === 'start') {
    const start = trimTime(originStart + delta, 0, Math.max(0, originEnd - minSpan))
    return { start, end: originEnd, seek: start }
  }
  if (mode === 'end') {
    const end = trimTime(originEnd + delta, Math.min(duration, originStart + minSpan), duration)
    return { start: originStart, end, seek: end }
  }
  const span = originEnd - originStart
  const start = trimTime(originStart + delta, 0, Math.max(0, duration - span))
  return { start, end: Math.min(duration, start + span), seek: start }
}

function trimValue(raw: string, label: string): { ok: true; value: number } | { ok: false; reason: string } {
  if (raw.trim().length === 0) return { ok: false, reason: `${label}必须是有限数字` }
  const value = Number(raw)
  if (!Number.isFinite(value)) return { ok: false, reason: `${label}必须是有限数字` }
  if (value < 0) return { ok: false, reason: `${label}不能为负` }
  return { ok: true, value }
}

function trimRangeProblem(start: number, end: number, duration: number, minSpan: number): string | null {
  if (start >= end) return '开始时间必须早于结束时间'
  if (end > duration + 1e-6) return `结束时间不能超过媒体时长 ${duration.toFixed(2)} s`
  const requiredSpan = Math.min(minSpan, duration)
  if (end - start < requiredSpan - 1e-9) {
    return `裁剪区间至少 ${requiredSpan.toFixed(2)} 秒`
  }
  return null
}

export function validateTrimInput(
  range: TrimRangeValue,
  field: 'start' | 'end',
  raw: string,
  duration: number,
  minSpan = 0.5,
): TrimInputResult {
  if (!Number.isFinite(duration) || duration <= 0) {
    return { ok: false, reason: '媒体时长尚未就绪' }
  }
  const label = field === 'start' ? '开始时间' : '结束时间'
  const parsed = trimValue(raw, label)
  if (!parsed.ok) return parsed
  const start = field === 'start' ? parsed.value : range.start
  const end = field === 'end' ? parsed.value : range.end
  const problem = trimRangeProblem(start, end, duration, minSpan)
  if (problem !== null) return { ok: false, reason: problem }
  const span = Math.min(minSpan, duration)
  const next =
    field === 'start'
      ? { start: trimTime(start, 0, Math.max(0, end - span)), end }
      : { start, end: trimTime(end, Math.min(duration, start + span), duration) }
  return { ok: true, range: next }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function lastVideoFrameIndex(fps: number, duration: number): number {
  const validFps = positive(fps, '帧率')
  const validDuration = positive(duration, '媒体时长')
  return Math.max(0, Math.ceil(validDuration * validFps - frameEpsilon) - 1)
}

export function frameIndexAt(timeSeconds: number, fps: number, duration?: number): number {
  const time = finite(timeSeconds, '取帧时间')
  const validFps = positive(fps, '帧率')
  const frame = Math.floor(Math.max(0, time) * validFps + frameEpsilon)
  if (duration === undefined) return frame
  return Math.min(frame, lastVideoFrameIndex(validFps, duration))
}

export function trimFrameRange(start: number, end: number, fps: number, duration?: number): FrameRange {
  const validStart = finite(start, '裁剪开始时间')
  const validEnd = finite(end, '裁剪结束时间')
  const validFps = positive(fps, '帧率')
  if (validStart < 0 || validEnd <= validStart) {
    throw new Error('裁剪起止时间无效')
  }
  const firstFrame = Math.ceil(validStart * validFps - frameEpsilon)
  let endFrameExclusive = Math.ceil(validEnd * validFps - frameEpsilon)
  if (duration !== undefined) {
    const totalFrames = Math.max(1, Math.ceil(positive(duration, '媒体时长') * validFps - frameEpsilon))
    endFrameExclusive = Math.min(endFrameExclusive, totalFrames)
  }
  if (endFrameExclusive <= firstFrame) throw new Error('裁剪区间内没有可用帧')
  return {
    fps: validFps,
    firstFrame,
    endFrameExclusive,
    lastFrame: endFrameExclusive - 1,
    frameCount: endFrameExclusive - firstFrame,
  }
}

function clipSubtitles(subtitles: readonly SubtitleCue[], start: number, end: number): TimelineSubtitle[] {
  const clipped: TimelineSubtitle[] = []
  for (const cue of subtitles) {
    const cueStart = Math.max(finite(cue.start, '字幕开始时间'), start)
    const cueEnd = Math.min(finite(cue.end, '字幕结束时间'), end)
    if (typeof cue.text !== 'string' || cue.text.length === 0) {
      throw new Error('字幕文本不能为空')
    }
    if (cueEnd <= cueStart) continue
    const localStart = roundMillis(cueStart - start)
    const localEnd = roundMillis(cueEnd - start)
    if (localEnd <= localStart) continue
    clipped.push({
      start: localStart,
      end: localEnd,
      duration: roundMillis(localEnd - localStart),
      text: cue.text,
    })
  }
  return clipped
}

export function selectionTimeline(input: SelectionTimelineInput): SelectionTimeline {
  const start = finite(input.start, '选区开始时间')
  const end = finite(input.end, '选区结束时间')
  const duration = positive(input.duration, '媒体时长')
  const rate = positive(input.audioSampleRate, '音频采样率')
  if (start < 0 || end <= start || end > duration + 1e-6) {
    throw new Error('选区时间范围无效')
  }
  const frameRange = trimFrameRange(start, end, input.fps, duration)
  const endSample = Math.min(Math.round(duration * rate), Math.round(end * rate))
  const startSample = Math.min(endSample, Math.round(start * rate))
  return {
    start,
    end,
    duration,
    frameRange,
    audioWindow: {
      startSample,
      endSample,
      sampleCount: Math.max(0, endSample - startSample),
      durationMs: Math.round((end - start) * 1000),
    },
    subtitles: clipSubtitles(input.subtitles ?? [], start, end),
  }
}

export function offsetMilliseconds(sampleDelta: number, sampleRate: number): number {
  return Math.round((sampleDelta / positive(sampleRate, '采样率')) * 100000) / 100
}

export function formatSeconds(seconds: number, digits = 2): string {
  return `${Math.max(0, seconds).toFixed(digits)} s`
}
