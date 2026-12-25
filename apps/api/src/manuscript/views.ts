import { buildPlan } from './plan.ts'
import type {
  AlignmentMode,
  ManuscriptPlanSegment,
  ManuscriptRevisionDetail,
  ManuscriptRevisionRecord,
  ManuscriptRevisionSummary,
  ManuscriptSnapshot,
  ManuscriptState,
  ManuscriptSummarySegment,
} from './types.ts'

export type SummaryMeta = {
  revision: number
  kind: 'initial' | 'revision'
  createdAt: string
  createdByUserId: string
}

const MODE_LABELS: Readonly<Record<AlignmentMode, string>> = {
  aligned: '自动匹配',
  mismatch: '匹配不足保留',
  transcribed: '转写保留',
}

function summarySegmentOf(segment: ManuscriptPlanSegment): ManuscriptSummarySegment {
  if (segment.kind === 'source') {
    return {
      kind: 'source',
      fromFrame: segment.fromFrame,
      toFrame: segment.toFrame,
      startSeconds: segment.startSeconds,
      endSeconds: segment.endSeconds,
    }
  }
  return {
    kind: 'insertion',
    fromFrame: segment.fromFrame,
    toFrame: segment.toFrame,
    startSeconds: segment.startSeconds,
    endSeconds: segment.endSeconds,
    insertionId: segment.insertionId,
    assetId: segment.asset.assetId,
    versionId: segment.asset.versionId,
    label: segment.label,
  }
}

export function summaryOf(snapshot: ManuscriptSnapshot, meta: SummaryMeta): ManuscriptRevisionSummary {
  const plan = buildPlan(snapshot.timeline, snapshot.insertions)
  const { source, timeline, alignment, cues, punctuation, insertions } = snapshot
  const action = meta.kind === 'initial' ? '初版原稿' : '修订原稿'
  return {
    revision: meta.revision,
    kind: meta.kind,
    description: `${action} · ${MODE_LABELS[alignment.mode]} · 插图 ${insertions.length} 张`,
    createdAt: meta.createdAt,
    createdByUserId: meta.createdByUserId,
    timeline,
    source: {
      format: source.format,
      fileName: source.fileName,
      byteSize: source.byteSize,
      parsedBy: source.parsedBy,
      digest: source.digest,
      charCount: source.charCount,
      paragraphCount: source.paragraphs.length,
    },
    mode: alignment.mode,
    similarity: alignment.similarity,
    cueCount: cues.length,
    correctedCount: cues.filter((cue) => cue.corrected).length,
    editedCount: cues.filter((cue) => cue.edited).length,
    punctuationIssueCount: punctuation.issues.length,
    insertionCount: insertions.length,
    planSegments: plan.segments.map(summarySegmentOf),
  }
}

export function detailOf(record: ManuscriptRevisionRecord): ManuscriptRevisionDetail {
  return {
    revision: record.revision,
    summary: record.summary,
    snapshot: record.snapshot,
    plan: buildPlan(record.snapshot.timeline, record.snapshot.insertions),
  }
}

export function stateOf(records: readonly ManuscriptRevisionRecord[]): ManuscriptState {
  const latest = [...records].sort((left, right) => right.revision - left.revision)
  const active = latest[0]
  return {
    initialized: latest.length > 0,
    currentRevision: active ? active.revision : null,
    revisions: latest.map((record) => record.summary),
    active: active ? detailOf(active) : null,
  }
}
