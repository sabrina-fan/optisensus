import { EditorError } from './errors.ts'
import type {
  EditorPauseTrimAppliedCut,
  EditorPauseTrimCutView,
  EditorPauseTrimSnapshot,
  EditorPauseTrimSummary,
} from './pause-types.ts'
import type { EditorSnapshot } from './types.ts'

type OutputKeepSegment = { fromFrame: number; toFrame: number }

export type OutputTimeline = {
  keepSegments: OutputKeepSegment[]
  cuts: EditorPauseTrimAppliedCut[]
  removedFrames: number
  sourceFrameCount: number
  outputFrameCount: number
  sourceDurationSeconds: number
  outputDurationSeconds: number
  mapFrame: (frame: number) => number
}

function secondsOf(frames: number, fps: number): number {
  return Math.round((frames / fps) * 1_000_000) / 1_000_000
}

export function offPauseTrim(): EditorPauseTrimSnapshot {
  return { enabled: false, appliedCutIds: [], cuts: [] }
}

export function pauseTrimOf(snapshot: EditorSnapshot): EditorPauseTrimSnapshot {
  return snapshot.pauseTrim ?? offPauseTrim()
}

function validCut(cut: EditorPauseTrimAppliedCut, frameCount: number): boolean {
  return (
    Number.isSafeInteger(cut.fromFrame) &&
    Number.isSafeInteger(cut.toFrame) &&
    cut.fromFrame >= 0 &&
    cut.toFrame <= frameCount &&
    cut.toFrame > cut.fromFrame
  )
}

function activeCutsOf(snapshot: EditorSnapshot): EditorPauseTrimAppliedCut[] {
  const trim = pauseTrimOf(snapshot)
  if (!trim.enabled || trim.cuts.length === 0) return []
  const { frameCount } = snapshot.source
  const sorted = trim.cuts
    .slice()
    .sort((left, right) => left.fromFrame - right.fromFrame || left.toFrame - right.toFrame)
  let previousEnd = 0
  for (const cut of sorted) {
    if (!validCut(cut, frameCount) || cut.fromFrame < previousEnd) {
      throw new EditorError('EDITOR_PAUSE_TRIM_INVALID', '已保存的停顿剪辑点不合法')
    }
    previousEnd = cut.toFrame
  }
  return sorted
}

function keepSegmentsOf(frameCount: number, cuts: readonly EditorPauseTrimAppliedCut[]): OutputKeepSegment[] {
  const segments: OutputKeepSegment[] = []
  let cursor = 0
  for (const cut of cuts) {
    if (cut.fromFrame > cursor) segments.push({ fromFrame: cursor, toFrame: cut.fromFrame })
    cursor = cut.toFrame
  }
  if (cursor < frameCount) segments.push({ fromFrame: cursor, toFrame: frameCount })
  return segments
}

function mapFrameThrough(frame: number, cuts: readonly EditorPauseTrimAppliedCut[]): number {
  let removed = 0
  for (const cut of cuts) {
    if (frame <= cut.fromFrame) break
    removed += Math.min(frame, cut.toFrame) - cut.fromFrame
  }
  return frame - removed
}

export function outputTimelineOf(snapshot: EditorSnapshot): OutputTimeline {
  const { frameCount, fps } = snapshot.source
  const cuts = activeCutsOf(snapshot)
  const removedFrames = cuts.reduce((total, cut) => total + (cut.toFrame - cut.fromFrame), 0)
  const outputFrameCount = frameCount - removedFrames
  return {
    keepSegments: keepSegmentsOf(frameCount, cuts),
    cuts,
    removedFrames,
    sourceFrameCount: frameCount,
    outputFrameCount,
    sourceDurationSeconds: secondsOf(frameCount, fps),
    outputDurationSeconds: secondsOf(outputFrameCount, fps),
    mapFrame: (frame: number) => mapFrameThrough(frame, cuts),
  }
}

export function pauseTrimSummaryOf(snapshot: EditorSnapshot): EditorPauseTrimSummary {
  const trim = pauseTrimOf(snapshot)
  const timeline = outputTimelineOf(snapshot)
  const cuts: EditorPauseTrimCutView[] = trim.enabled
    ? timeline.cuts.map((cut) => ({
        ...cut,
        outputFromFrame: timeline.mapFrame(cut.fromFrame),
        outputToFrame: timeline.mapFrame(cut.toFrame),
        removedFrames: cut.toFrame - cut.fromFrame,
      }))
    : []
  return {
    enabled: trim.enabled,
    ...(trim.analysisId === undefined ? {} : { analysisId: trim.analysisId }),
    appliedCutCount: cuts.length,
    removedFrames: timeline.removedFrames,
    sourceFrameCount: timeline.sourceFrameCount,
    outputFrameCount: timeline.outputFrameCount,
    sourceDurationSeconds: timeline.sourceDurationSeconds,
    outputDurationSeconds: timeline.outputDurationSeconds,
    cuts,
  }
}
