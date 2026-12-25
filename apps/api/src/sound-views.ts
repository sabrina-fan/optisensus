import type { SoundPlayback } from './sound-platform.service.js'
import type {
  SoundExportRecord,
  SoundExportView,
  SoundRevisionDetail,
  SoundRevisionRecord,
} from './sound/types.js'
import { round6 } from './sound/values.js'

export function soundExportViewOf(record: SoundExportRecord, playback: SoundPlayback): SoundExportView {
  return { ...record, playback }
}

export type SoundRevisionDetailView = SoundRevisionDetail

export function soundRevisionDetailOf(
  record: SoundRevisionRecord,
  exports: SoundExportView[],
): SoundRevisionDetailView {
  return {
    id: record.id,
    revision: record.revision,
    editorRevision: record.editorRevision,
    createdAt: record.createdAt,
    createdByUserId: record.createdByUserId,
    summary: record.summary,
    snapshot: record.snapshot,
    exports,
  }
}

export function editorInfoOf(
  revision: {
    revision: number
    snapshot: { source: { fps: number; frameCount: number } }
  } | null,
): {
  initialized: boolean
  revision: number | null
  fps: number | null
  frameCount: number | null
  durationSeconds: number | null
} {
  if (revision === null) {
    return { initialized: false, revision: null, fps: null, frameCount: null, durationSeconds: null }
  }
  const { fps, frameCount } = revision.snapshot.source
  return {
    initialized: true,
    revision: revision.revision,
    fps,
    frameCount,
    durationSeconds: round6(frameCount / fps),
  }
}
