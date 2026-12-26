import { runAdapter } from '../adapter.mts'
import { EditorError } from '../../../apps/api/src/editor/errors.ts'
import { cutPointsFromEvidence } from '../../../apps/api/src/editor/pause-cuts.ts'
import {
  buildInitialSnapshot,
  buildRevisionSnapshot,
  editorAssetKey,
  editorPreview,
} from '../../../apps/api/src/editor/timeline.ts'
import type {
  EditorAssetRef,
  InitTimelineInput,
  SaveTimelineInput,
  EditorPreview,
} from '../../../apps/api/src/editor/types.ts'

type Input =
  | {
      source: EditorAssetRef
      assets: EditorAssetRef[]
      timeline: InitTimelineInput
      revision: SaveTimelineInput
    }
  | {
      source: Parameters<typeof cutPointsFromEvidence>[1]
      evidence: Parameters<typeof cutPointsFromEvidence>[0]
    }

function segments(preview: EditorPreview) {
  return preview.segments.map(({ asset, fromFrame, toFrame }) => [asset.assetId, fromFrame, toFrame])
}

await runAdapter((input: Input) => {
  if ('evidence' in input)
    return cutPointsFromEvidence(input.evidence, input.source).map(({ fromFrame, toFrame, status }) => [
      fromFrame,
      toFrame,
      status,
    ])
  const initial = buildInitialSnapshot(input.timeline, input.source)
  const assets = new Map(input.assets.map((asset) => [editorAssetKey(asset.assetId, asset.versionId), asset]))
  try {
    const updated = buildRevisionSnapshot(initial, input.revision, assets)
    const preview = editorPreview(updated, 1)
    const { audio, subtitles } = preview
    return {
      original: segments(editorPreview(initial, 0)),
      segments: segments(preview),
      audio: [audio.assetId, audio.versionId, audio.preserved],
      subtitles: subtitles.map((s) => [s.text, s.startSeconds, s.endSeconds]),
    }
  } catch (error) {
    if (
      error instanceof EditorError &&
      (error.code === 'EDITOR_REPLACEMENT_OVERLAP' || error.code === 'EDITOR_REPLACEMENT_INVALID')
    )
      return { original: segments(editorPreview(initial, 0)), error: error.code }
    throw error
  }
})
