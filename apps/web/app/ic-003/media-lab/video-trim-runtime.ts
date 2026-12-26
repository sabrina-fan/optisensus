import { trimFrameRange, type FrameRange } from './timing.ts'
import type { TrimRange } from './audio-trim-runtime.ts'

export const VIDEO_FPS = 30

export function fullVideoRange(duration: number, fps = VIDEO_FPS): TrimRange {
  if (duration <= 0) return { start: 0, end: 0 }
  const frames = Math.max(1, Math.floor(duration * fps + 1e-6))
  return { start: 0, end: Math.min(duration, frames / fps) }
}

export type VideoFrameSummary = {
  range: FrameRange
  durationSeconds: number
  text: string
}

export function videoFrameSummary(range: TrimRange, duration: number, fps = VIDEO_FPS): VideoFrameSummary {
  const frameRange = trimFrameRange(range.start, range.end, fps, duration > 0 ? duration : undefined)
  return {
    range: frameRange,
    durationSeconds: range.end - range.start,
    text: `输出（本机模拟）：CFR${fps} 帧 ${frameRange.firstFrame}–${frameRange.lastFrame}（${frameRange.frameCount} 帧）· 时长 ${(range.end - range.start).toFixed(2)} s`,
  }
}

export function safeVideoFrameSummary(
  range: TrimRange,
  duration: number,
  fps = VIDEO_FPS,
): { summary: VideoFrameSummary | null; error: string | null } {
  try {
    return { summary: videoFrameSummary(range, duration, fps), error: null }
  } catch (error) {
    return { summary: null, error: error instanceof Error ? error.message : String(error) }
  }
}
