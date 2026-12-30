import type {
  EditorRevisionDetail,
  EditorRevisionRecord,
  EditorRevisionSummary,
  EditorState,
} from './types.js'
import { layersOf } from './layers.js'
import { editorPreview } from './timeline.js'

export function editorDetailOf(record: EditorRevisionRecord): EditorRevisionDetail {
  return {
    revision: record.revision,
    summary: record.summary,
    snapshot: record.snapshot,
    preview: editorPreview(record.snapshot, record.revision),
    layers: layersOf(record.snapshot),
  }
}

export function editorStateOf(
  records: readonly EditorRevisionRecord[],
  active: EditorRevisionRecord | null = records[0] ?? null,
): EditorState {
  const summaries: EditorRevisionSummary[] = records.map((record) => record.summary)
  const current = records[0]
  return {
    initialized: current !== undefined,
    currentRevision: current?.revision ?? null,
    revisions: summaries,
    active: active === null ? null : editorDetailOf(active),
    ...(current ? { layers: layersOf(current.snapshot) } : {}),
  }
}
