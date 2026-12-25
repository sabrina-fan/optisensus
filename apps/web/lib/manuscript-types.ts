export type ManuscriptFileFormat = 'docx' | 'txt' | 'md'
type ManuscriptFormat = ManuscriptFileFormat | 'paste'
type ManuscriptParsedBy = 'browser' | 'paste'
export type AlignmentMode = 'aligned' | 'mismatch' | 'transcribed'

export type ManuscriptImportErrorCode =
  | 'file-size'
  | 'short-read'
  | 'unsupported-format'
  | 'docx-too-large'
  | 'docx-unsafe'
  | 'docx-unreadable'
  | 'decode-failed'
  | 'text-invalid'

type ManuscriptImportError = {
  code: ManuscriptImportErrorCode
  message: string
}

export type ManuscriptSourceDraft = {
  format: ManuscriptFormat
  fileName: string
  byteSize: number
  parsedBy: ManuscriptParsedBy
  text: string
  paragraphs: string[]
  charCount: number
}

type ManuscriptImportSuccess = {
  ok: true
  source: ManuscriptSourceDraft
}

type ManuscriptImportFailure = {
  ok: false
  error: ManuscriptImportError
}

export type ManuscriptImportResult = ManuscriptImportSuccess | ManuscriptImportFailure

type ManuscriptTimeline = {
  fps: number
  frameCount: number
  durationSeconds: number
}

type ManuscriptRecognitionCue = {
  id: string
  fromFrame: number
  toFrame: number
  text: string
}

export type ManuscriptDraftCue = {
  id: string
  fromFrame: number
  toFrame: number
  heardText: string
  autoText: string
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

type PunctuationIssue = {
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

type ManuscriptAssetRef = {
  assetId: string
  versionId: string
  name: string
  kind: 'image'
  contentType: string
  fileName: string
  sha256: string
  byteSize: number
}

type ManuscriptInsertion = {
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

type InsertionPlanSegment = {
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

type ManuscriptSource = {
  format: ManuscriptFormat
  fileName: string
  byteSize: number
  parsedBy: ManuscriptParsedBy
  digest: string
  charCount: number
  text: string
  paragraphs: string[]
}

export type ManuscriptSnapshot = {
  formatVersion: 1
  source: ManuscriptSource
  timeline: ManuscriptTimeline
  alignment: AlignmentState
  recognizedCues: ManuscriptRecognitionCue[]
  cues: ManuscriptCue[]
  punctuation: PunctuationReport
  insertions: ManuscriptInsertion[]
}

type ManuscriptSummarySegment =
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

type FinalCueInput = {
  id: string
  text: string
}

export type InsertionInput = {
  id?: string
  assetId: string
  versionId: string
  atSeconds: number
  durationSeconds?: number
  label?: string
}

export type ManuscriptSubmitBody = {
  manuscript: {
    format: ManuscriptFormat
    fileName: string
    byteSize: number
    parsedBy: ManuscriptParsedBy
    text: string
  }
  timeline: { fps: number; frameCount: number }
  recognizedCues: { id?: string; fromFrame: number; toFrame: number; text: string }[]
  finalCues: FinalCueInput[]
  insertions: InsertionInput[]
}

export type ManuscriptSaveBody = ManuscriptSubmitBody & { expectedRevision: number }

export type ManuscriptAnalyzeBody = {
  text: string
  timeline: { fps: number; frameCount: number }
  recognizedCues: { id?: string; fromFrame: number; toFrame: number; text: string }[]
}

export type InsertionDraft = {
  key: string
  assetId: string
  versionId: string
  atSeconds: string
  durationSeconds: string
  label: string
}

export type ManuscriptAssetOption = {
  assetId: string
  versionId: string
  name: string
  kind: 'image'
  contentType: string
  fileName: string
}

export type ManuscriptPreviewSegment =
  | { kind: 'source'; fromFrame: number; toFrame: number }
  | {
      kind: 'insertion'
      fromFrame: number
      toFrame: number
      key: string
      label: string
      assetId: string
      assetName: string | null
    }
