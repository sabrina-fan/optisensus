import type {
  EditorPreview,
  EditorPreviewSegment,
  EditorPreviewSubtitle,
  EditorSnapshot,
  EditorAssetRef,
  EditorReplacement,
} from './types.ts'
import { isMainLayer, layersOf } from './layers.ts'
import { outputTimelineOf, pauseTrimSummaryOf, type OutputTimeline } from './pause-timeline.ts'
import { mappedSubtitleFields, secondsOf } from './timeline-pause.ts'
type SegmentInput = {
  kind: EditorPreviewSegment['kind']
  fromFrame: number
  toFrame: number
  fps: number
  asset: EditorAssetRef
  replacement?: EditorReplacement
}

function segmentOf(input: SegmentInput): EditorPreviewSegment {
  const { kind, fromFrame, toFrame, fps, asset, replacement } = input
  return {
    kind,
    fromFrame,
    toFrame,
    startSeconds: secondsOf(fromFrame, fps),
    endSeconds: secondsOf(toFrame, fps),
    asset,
    ...replacement,
  }
}

function previewSegments(snapshot: EditorSnapshot): EditorPreviewSegment[] {
  const { fps, frameCount, asset } = snapshot.source
  const segments: EditorPreviewSegment[] = []
  let cursor = 0
  for (const replacement of snapshot.replacements) {
    if (isMainLayer(replacement) && replacement.fromFrame > cursor) {
      segments.push(
        segmentOf({ kind: 'source', fromFrame: cursor, toFrame: replacement.fromFrame, fps, asset }),
      )
    }
    segments.push(
      segmentOf({
        kind: 'replacement',
        fromFrame: replacement.fromFrame,
        toFrame: replacement.toFrame,
        fps,
        asset: replacement.asset,
        replacement,
      }),
    )
    if (isMainLayer(replacement)) cursor = replacement.toFrame
  }
  if (cursor < frameCount) {
    segments.push(segmentOf({ kind: 'source', fromFrame: cursor, toFrame: frameCount, fps, asset }))
  }
  return segments.sort((a, b) => a.fromFrame - b.fromFrame)
}

function previewSubtitles(snapshot: EditorSnapshot, timeline: OutputTimeline): EditorPreviewSubtitle[] {
  const { fps } = snapshot.source
  return snapshot.subtitles.map((entry) => ({
    ...entry,
    startSeconds: secondsOf(entry.fromFrame, fps),
    endSeconds: secondsOf(entry.toFrame, fps),
    ...mappedSubtitleFields(entry, timeline, fps),
  }))
}

export function editorPreview(snapshot: EditorSnapshot, revision: number): EditorPreview {
  layersOf(snapshot)
  const timeline = outputTimelineOf(snapshot)
  return {
    revision,
    width: snapshot.source.width,
    height: snapshot.source.height,
    fps: snapshot.source.fps,
    frameCount: timeline.outputFrameCount,
    durationSeconds: timeline.outputDurationSeconds,
    source: { ...snapshot.source.asset },
    audio: { ...snapshot.audio },
    subtitles: previewSubtitles(snapshot, timeline),
    segments: previewSegments(snapshot),
    pauseTrim: pauseTrimSummaryOf(snapshot),
  }
}
