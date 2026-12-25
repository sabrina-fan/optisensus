import type { JsonRecord } from './identity-client.ts'
import type {
  AlignmentMode,
  ManuscriptAnalysis,
  ManuscriptPlan,
  ManuscriptPlanSegment,
  ManuscriptRevisionDetail,
  ManuscriptRevisionSummary,
  ManuscriptSnapshot,
  ManuscriptState,
  PunctuationReport,
} from './manuscript-types.ts'

const MODES = new Set<string>(['aligned', 'mismatch', 'transcribed'])

function recordOf(value: unknown, field: string): JsonRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`原稿响应缺少 ${field}`)
  }
  return value as JsonRecord
}

function listOf(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`原稿响应缺少 ${field}`)
  return value
}

function textOf(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`原稿响应字段无效 ${field}`)
  return value
}

function numberOf(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`原稿响应字段无效 ${field}`)
  }
  return value
}

function booleanOf(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`原稿响应字段无效 ${field}`)
  return value
}

function modeOf(value: unknown, field: string): AlignmentMode {
  if (typeof value !== 'string' || !MODES.has(value)) {
    throw new Error(`原稿响应字段无效 ${field}`)
  }
  return value as AlignmentMode
}

function parsePunctuation(value: unknown): PunctuationReport {
  const raw = recordOf(value, 'punctuation')
  const issues = listOf(raw.issues, 'punctuation.issues')
  for (const item of issues) {
    const issue = recordOf(item, 'punctuation.issue')
    numberOf(issue.index, 'punctuation.issue.index')
    numberOf(issue.paragraphIndex, 'punctuation.issue.paragraphIndex')
    textOf(issue.char, 'punctuation.issue.char')
    textOf(issue.message, 'punctuation.issue.message')
    if (issue.suggestion !== null && typeof issue.suggestion !== 'string') {
      throw new Error('原稿响应字段无效 punctuation.issue.suggestion')
    }
  }
  return {
    issues: issues as PunctuationReport['issues'],
    clean: booleanOf(raw.clean, 'punctuation.clean'),
  }
}

function parseSnapshot(value: unknown): ManuscriptSnapshot {
  const raw = recordOf(value, 'snapshot')
  if (raw.formatVersion !== 1) throw new Error('原稿快照版本无效')
  recordOf(raw.source, 'snapshot.source')
  recordOf(raw.timeline, 'snapshot.timeline')
  const alignment = recordOf(raw.alignment, 'snapshot.alignment')
  modeOf(alignment.mode, 'snapshot.alignment.mode')
  listOf(raw.recognizedCues, 'snapshot.recognizedCues')
  listOf(raw.cues, 'snapshot.cues')
  listOf(raw.insertions, 'snapshot.insertions')
  parsePunctuation(raw.punctuation)
  return raw as unknown as ManuscriptSnapshot
}

function parsePlanSegment(value: unknown): ManuscriptPlanSegment {
  const raw = recordOf(value, 'plan.segment')
  const kind = textOf(raw.kind, 'plan.segment.kind')
  if (kind !== 'source' && kind !== 'insertion') throw new Error('原稿响应字段无效 plan.segment.kind')
  numberOf(raw.fromFrame, 'plan.segment.fromFrame')
  numberOf(raw.toFrame, 'plan.segment.toFrame')
  numberOf(raw.startSeconds, 'plan.segment.startSeconds')
  numberOf(raw.endSeconds, 'plan.segment.endSeconds')
  if (kind === 'insertion') {
    recordOf(raw.asset, 'plan.segment.asset')
    textOf(raw.label, 'plan.segment.label')
  }
  return raw as unknown as ManuscriptPlanSegment
}

function parsePlan(value: unknown): ManuscriptPlan {
  const raw = recordOf(value, 'plan')
  numberOf(raw.fps, 'plan.fps')
  numberOf(raw.frameCount, 'plan.frameCount')
  numberOf(raw.durationSeconds, 'plan.durationSeconds')
  const segments = listOf(raw.segments, 'plan.segments').map(parsePlanSegment)
  return { ...(raw as unknown as ManuscriptPlan), segments }
}

function parseSummary(value: unknown): ManuscriptRevisionSummary {
  const raw = recordOf(value, 'summary')
  numberOf(raw.revision, 'summary.revision')
  textOf(raw.description, 'summary.description')
  modeOf(raw.mode, 'summary.mode')
  recordOf(raw.source, 'summary.source')
  recordOf(raw.timeline, 'summary.timeline')
  listOf(raw.planSegments, 'summary.planSegments')
  return raw as unknown as ManuscriptRevisionSummary
}

function parseDetailValue(value: unknown): ManuscriptRevisionDetail {
  const raw = recordOf(value, 'detail')
  const revision = numberOf(raw.revision, 'detail.revision')
  const summary = parseSummary(raw.summary)
  if (summary.revision !== revision) throw new Error('原稿修订摘要与版本不一致')
  return {
    revision,
    summary,
    snapshot: parseSnapshot(raw.snapshot),
    plan: parsePlan(raw.plan),
  }
}

export function parseManuscriptState(payload: JsonRecord): ManuscriptState {
  const raw = recordOf(payload.manuscript, 'manuscript')
  const initialized = booleanOf(raw.initialized, 'manuscript.initialized')
  const currentRevision =
    raw.currentRevision === null ? null : numberOf(raw.currentRevision, 'manuscript.currentRevision')
  const revisions = listOf(raw.revisions, 'manuscript.revisions').map(parseSummary)
  const active = raw.active === null ? null : parseDetailValue(raw.active)
  return { initialized, currentRevision, revisions, active }
}

export function parseManuscriptDetail(payload: JsonRecord): ManuscriptRevisionDetail {
  return parseDetailValue(payload.detail)
}

export function parseManuscriptAnalysis(payload: JsonRecord): ManuscriptAnalysis {
  const raw = recordOf(payload.analysis, 'analysis')
  const mode = modeOf(raw.mode, 'analysis.mode')
  const similarity = numberOf(raw.similarity, 'analysis.similarity')
  const corrections = listOf(raw.corrections, 'analysis.corrections').map((item) => {
    const correction = recordOf(item, 'analysis.correction')
    textOf(correction.cueId, 'analysis.correction.cueId')
    textOf(correction.before, 'analysis.correction.before')
    textOf(correction.after, 'analysis.correction.after')
    return correction as unknown as ManuscriptAnalysis['corrections'][number]
  })
  const punctuation = parsePunctuation(raw.punctuation)
  const cues = listOf(raw.cues, 'analysis.cues').map((item) => {
    const cue = recordOf(item, 'analysis.cue')
    textOf(cue.id, 'analysis.cue.id')
    numberOf(cue.fromFrame, 'analysis.cue.fromFrame')
    numberOf(cue.toFrame, 'analysis.cue.toFrame')
    textOf(cue.heardText, 'analysis.cue.heardText')
    textOf(cue.autoText, 'analysis.cue.autoText')
    textOf(cue.text, 'analysis.cue.text')
    booleanOf(cue.corrected, 'analysis.cue.corrected')
    booleanOf(cue.edited, 'analysis.cue.edited')
    return cue as unknown as ManuscriptAnalysis['cues'][number]
  })
  return { mode, similarity, corrections, punctuation, cues }
}
