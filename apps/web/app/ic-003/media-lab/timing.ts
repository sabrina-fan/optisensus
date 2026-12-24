const frameEpsilon = 1e-9

export type FrameRange = {
  fps: number
  firstFrame: number
  endFrameExclusive: number
  lastFrame: number
  frameCount: number
}

export type SubtitleCue = {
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

export type TimelineSubtitle = {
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
