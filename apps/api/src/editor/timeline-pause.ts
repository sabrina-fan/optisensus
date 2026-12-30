import { isMainLayer } from './layers.ts'
import { pauseTrimOf, type OutputTimeline } from './pause-timeline.ts'
import type { EditorPreviewSubtitle, EditorSnapshot } from './types.ts'

export function secondsOf(frames: number, fps: number): number {
  return Math.round((frames / fps) * 1_000_000) / 1_000_000
}

function baseDescriptionOf(snapshot: EditorSnapshot, revision: number): string {
  if (revision === 0) return '初版时间线'
  const firstSecond = Math.max(1, Math.ceil(snapshot.source.fps))
  if (
    snapshot.replacements.some(
      (entry) => isMainLayer(entry) && entry.fromFrame === 0 && entry.toFrame >= firstSecond,
    )
  ) {
    return '替换首秒'
  }
  return snapshot.replacements.length > 0 ? '素材替换修订' : '时间线修订'
}

export function descriptionOf(snapshot: EditorSnapshot, revision: number): string {
  const pause = pauseDescriptionOf(snapshot)
  return [baseDescriptionOf(snapshot, revision), pause, '保留原音轨']
    .filter((part): part is string => part !== undefined)
    .join(' · ')
}

function pauseDescriptionOf(snapshot: EditorSnapshot): string | undefined {
  const trim = pauseTrimOf(snapshot)
  if (!trim.enabled) return undefined
  return trim.cuts.length > 0 ? `缩短停顿 ${trim.cuts.length} 处` : '停顿剪辑待确认'
}

export function mappedSubtitleFields(
  entry: { fromFrame: number; toFrame: number },
  timeline: OutputTimeline,
  fps: number,
):
  | Pick<
      EditorPreviewSubtitle,
      'outputFromFrame' | 'outputToFrame' | 'outputStartSeconds' | 'outputEndSeconds'
    >
  | Record<string, never> {
  if (timeline.removedFrames === 0) return {}
  const outputFromFrame = timeline.mapFrame(entry.fromFrame)
  const outputToFrame = timeline.mapFrame(entry.toFrame)
  return {
    outputFromFrame,
    outputToFrame,
    outputStartSeconds: secondsOf(outputFromFrame, fps),
    outputEndSeconds: secondsOf(outputToFrame, fps),
  }
}
