export const MANUSCRIPT_MAX_FILE_BYTES = 12_000_000
export const MANUSCRIPT_MAX_TEXT_CHARS = 40_000
export const MANUSCRIPT_MAX_CUES = 2000
export const MANUSCRIPT_MAX_CUE_CHARS = 500
export const MANUSCRIPT_MAX_INSERTIONS = 20
export const MANUSCRIPT_MAX_INSERTION_SECONDS = 1800
export const MANUSCRIPT_DEFAULT_DURATION_SECONDS = 3.24
export const MANUSCRIPT_MAX_LABEL_CHARS = 32
export const MANUSCRIPT_DEFAULT_LABEL = '用户提供的截图'
export const MANUSCRIPT_MAX_FPS = 240
export const MANUSCRIPT_MAX_FRAMES = 1_000_000
export const MANUSCRIPT_NEAR_END_FACTOR = 0.65

export type ManuscriptFormat = 'docx' | 'txt' | 'md' | 'paste'
export type ManuscriptParsedBy = 'browser' | 'paste'
export type AlignmentMode = 'aligned' | 'mismatch' | 'transcribed'

export type ManuscriptSourceInput = {
  format: string
  fileName: string
  byteSize: number
  parsedBy: string
  text: string
}

export type ManuscriptSource = {
  format: ManuscriptFormat
  fileName: string
  byteSize: number
  parsedBy: ManuscriptParsedBy
  digest: string
  charCount: number
  text: string
  paragraphs: string[]
}

export type ManuscriptTimelineInput = {
  fps: number
  frameCount: number
}

export type ManuscriptTimeline = {
  fps: number
  frameCount: number
  durationSeconds: number
}

export type CueInput = {
  id?: string
  fromFrame: number
  toFrame: number
  text: string
}

export type FinalCueInput = {
  id: string
  text: string
}

export type RecognizeCue = {
  id: string
  fromFrame: number
  toFrame: number
  text: string
}

export type ManuscriptCue = {
  id: string
  fromFrame: number
  toFrame: number
  heardText: string
  autoText: string
  text: string
  corrected: boolean
  edited: boolean
}

export type AlignmentCorrection = {
  cueId: string
  before: string
  after: string
}

type AlignmentState = {
  mode: AlignmentMode
  similarity: number
  corrections: AlignmentCorrection[]
}

export type PunctuationIssue = {
  index: number
  paragraphIndex: number
  char: string
  kind: 'ascii-punctuation' | 'unpaired-quote' | 'unpaired-bracket'
  message: string
  suggestion: string | null
}

export type PunctuationReport = {
  issues: PunctuationIssue[]
  clean: boolean
}

export type ManuscriptAssetRef = {
  assetId: string
  versionId: string
  name: string
  kind: 'image'
  contentType: string
  fileName: string
  sha256: string
  byteSize: number
}

export type InsertionInput = {
  id?: string
  assetId: string
  versionId: string
  atSeconds: number
  durationSeconds?: number
  label?: string
}

export type ManuscriptInsertion = {
  id: string
  asset: ManuscriptAssetRef
  atSeconds: number
  durationSeconds: number
  startFrame: number
  endFrame: number
  label: string
}

type SourcePlanSegment = {
  kind: 'source'
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
}

export type InsertionPlanSegment = {
  kind: 'insertion'
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  insertionId: string
  asset: ManuscriptAssetRef
  label: string
  atSeconds: number
  durationSeconds: number
}

export type ManuscriptPlanSegment = SourcePlanSegment | InsertionPlanSegment

export type ManuscriptPlan = {
  fps: number
  frameCount: number
  durationSeconds: number
  segments: ManuscriptPlanSegment[]
}

export type ManuscriptSnapshot = {
  formatVersion: 1
  source: ManuscriptSource
  timeline: ManuscriptTimeline
  alignment: AlignmentState
  recognizedCues: RecognizeCue[]
  cues: ManuscriptCue[]
  punctuation: PunctuationReport
  insertions: ManuscriptInsertion[]
}

export type ManuscriptSummarySegment =
  | SourcePlanSegment
  | {
      kind: 'insertion'
      fromFrame: number
      toFrame: number
      startSeconds: number
      endSeconds: number
      insertionId: string
      assetId: string
      versionId: string
      label: string
    }

export type ManuscriptRevisionSummary = {
  revision: number
  kind: 'initial' | 'revision'
  description: string
  createdAt: string
  createdByUserId: string
  timeline: ManuscriptTimeline
  source: {
    format: ManuscriptFormat
    fileName: string
    byteSize: number
    parsedBy: ManuscriptParsedBy
    digest: string
    charCount: number
    paragraphCount: number
  }
  mode: AlignmentMode
  similarity: number
  cueCount: number
  correctedCount: number
  editedCount: number
  punctuationIssueCount: number
  insertionCount: number
  planSegments: ManuscriptSummarySegment[]
}

export type ManuscriptRevisionDetail = {
  revision: number
  summary: ManuscriptRevisionSummary
  snapshot: ManuscriptSnapshot
  plan: ManuscriptPlan
}

export type ManuscriptState = {
  initialized: boolean
  currentRevision: number | null
  revisions: ManuscriptRevisionSummary[]
  active: ManuscriptRevisionDetail | null
}

export type ManuscriptAnalysis = {
  mode: AlignmentMode
  similarity: number
  corrections: AlignmentCorrection[]
  punctuation: PunctuationReport
  cues: ManuscriptCue[]
}

export type InitManuscriptInput = {
  manuscript: ManuscriptSourceInput
  timeline: ManuscriptTimelineInput
  recognizedCues: CueInput[]
  finalCues: FinalCueInput[]
  insertions: InsertionInput[]
}

export type SaveManuscriptInput = InitManuscriptInput & {
  expectedRevision: number
}

export type AnalyzeManuscriptInput = {
  text: string
  timeline: ManuscriptTimelineInput
  recognizedCues: CueInput[]
}

export type ManuscriptScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  projectId: string
}

export type ManuscriptRevisionRecord = {
  id: string
  scope: ManuscriptScope
  revision: number
  snapshot: ManuscriptSnapshot
  summary: ManuscriptRevisionSummary
  createdByUserId: string
  createdAt: string
}
