export type EditorAssetKind = 'image' | 'video'
type EditorEndMode = 'loop' | 'hold'

export type EditorAssetRef = {
  assetId: string
  versionId: string
  name: string
  kind: EditorAssetKind
  contentType: string
  fileName: string
  sha256: string
  byteSize: number
}

export type EditorReplacement = {
  nodeId: string
  instance: string
  fromFrame: number
  toFrame: number
  asset: EditorAssetRef
  x?: number
  y?: number
  sourceIn?: number
  sourceFrames?: number
  endMode?: EditorEndMode
}

export type EditorLayer = {
  nodeId: string
  instance: string
  kind: EditorAssetKind
  label: string
  fromFrame: number
  toFrame: number
  zIndex: number
  layout: { x: number; y: number; width: number; height: number }
}

type EditorSubtitle = {
  id: string
  fromFrame: number
  toFrame: number
  text: string
}

export type EditorPauseTrimOptions = {
  noiseDb: number
  minDurationMs: number
}

export type EditorPauseTrimInterval = {
  beginMs: number
  endMs: number
}

type SpeechPauseEvidence = {
  engine?: never
  schemaVersion: string
  timeBase: string
  audio: {
    original: { durationMs: number; formatName?: string; sampleRate?: number; channels?: number }
    normalized?: { durationMs?: number; sampleRate?: number; channels?: number }
  }
  silence: {
    noiseDb?: number
    minDurationMs?: number
    intervals: EditorPauseTrimInterval[]
    totalMs?: number
  }
  voice: {
    source?: string
    intervals: EditorPauseTrimInterval[]
    totalMs?: number
  }
  localVoice: {
    intervals: EditorPauseTrimInterval[]
    totalMs?: number
  }
  voiceComparison: {
    overlapMs?: number
    cloudVoiceMs?: number
    localVoiceMs?: number
    consistent: boolean
  }
  review: {
    required: boolean
    reasons: string[]
  }
  speechRate?: unknown
}

type SilencePauseEvidence = Pick<SpeechPauseEvidence, 'audio' | 'silence' | 'review'> & {
  engine: 'ffmpeg'
  schemaVersion: 'ffmpeg.silence.v1'
  timeBase: 'milliseconds'
}

export type EditorPauseTrimEvidence = SpeechPauseEvidence | SilencePauseEvidence

export type EditorPauseTrimCutReason =
  | 'analysis_review_required'
  | 'voice_evidence_mismatch'
  | 'no_voice_evidence'
  | 'voice_overlap'
  | 'local_voice_overlap'
  | 'duration_mismatch'
  | 'edge_pause'
  | 'too_close_to_previous'

export type EditorPauseTrimCutPoint = {
  id: string
  silenceStartMs: number
  silenceEndMs: number
  cutStartMs: number
  cutEndMs: number
  fromFrame: number
  toFrame: number
  status: 'pending' | 'uncertain'
  reasons: EditorPauseTrimCutReason[]
}

type EditorPauseTrimAppliedCut = {
  id: string
  silenceStartMs: number
  silenceEndMs: number
  cutStartMs: number
  cutEndMs: number
  fromFrame: number
  toFrame: number
}

type EditorPauseTrimSnapshot = {
  enabled: boolean
  analysisId?: string
  appliedCutIds: string[]
  cuts: EditorPauseTrimAppliedCut[]
}

type EditorPauseTrimCutView = EditorPauseTrimAppliedCut & {
  outputFromFrame: number
  outputToFrame: number
  removedFrames: number
}

export type EditorPauseTrimSummary = {
  enabled: boolean
  analysisId?: string
  appliedCutCount: number
  removedFrames: number
  sourceFrameCount: number
  outputFrameCount: number
  sourceDurationSeconds: number
  outputDurationSeconds: number
  cuts: EditorPauseTrimCutView[]
}

export type EditorPauseTrimAnalysisView = {
  analysisId: string
  sourceAssetId: string
  sourceVersionId: string
  sourceDurationMs: number
  speechAnalysisId: string
  options: EditorPauseTrimOptions
  evidence: EditorPauseTrimEvidence
  cutPoints: EditorPauseTrimCutPoint[]
  createdAt: string
}

export type EditorPauseTrimRequest = {
  enabled: boolean
  analysisId?: string
  confirmedCutPointIds?: string[]
}

export type EditorPauseTrimDraft = {
  enabled: boolean
  analysisId?: string
  confirmedCutPointIds: string[]
  touched: boolean
}

type EditorOriginalAudio = {
  trackId: string
  source: string
  assetId: string
  versionId: string
  fileName: string
  preserved: boolean
}

export type EditorSnapshot = {
  layers?: EditorLayer[]
  formatVersion: number
  source: {
    nodeId: string
    asset: EditorAssetRef
    width: number
    height: number
    fps: number
    frameCount: number
  }
  audio: EditorOriginalAudio
  replacements: EditorReplacement[]
  subtitles: EditorSubtitle[]
  pauseTrim?: EditorPauseTrimSnapshot
}

type EditorSummaryReplacement = {
  nodeId?: string
  instance?: string
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  assetId: string
  versionId: string
  name: string
  kind: EditorAssetKind
  x?: number
  y?: number
  sourceIn?: number
  sourceFrames?: number
  endMode?: 'hold' | 'loop'
}

export type EditorSummarySubtitle = {
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  text: string
  outputFromFrame?: number
  outputToFrame?: number
  outputStartSeconds?: number
  outputEndSeconds?: number
}

export type EditorRevisionSummary = {
  revision: number
  kind: 'initial' | 'revision'
  description: string
  createdAt: string
  createdByUserId: string
  durationSeconds: number
  width: number
  height: number
  fps: number
  frameCount: number
  source: { assetId: string; versionId: string; name: string; kind: EditorAssetKind }
  audio: EditorOriginalAudio
  replacementCount: number
  replacements: EditorSummaryReplacement[]
  subtitleCount: number
  subtitles: EditorSummarySubtitle[]
  pauseTrim?: EditorPauseTrimSummary
}

export type EditorPreviewSegment = {
  kind: 'source' | 'replacement'
  fromFrame: number
  toFrame: number
  startSeconds: number
  endSeconds: number
  asset: EditorAssetRef
  nodeId?: string
  instance?: string
  x?: number
  y?: number
  sourceIn?: number
  sourceFrames?: number
  endMode?: EditorEndMode
}

export type EditorPreview = {
  revision: number
  width: number
  height: number
  fps: number
  frameCount: number
  durationSeconds: number
  source: EditorAssetRef
  audio: EditorOriginalAudio
  subtitles: (EditorSummarySubtitle & { id: string })[]
  segments: EditorPreviewSegment[]
  pauseTrim?: EditorPauseTrimSummary
}

export type EditorRevisionDetail = {
  revision: number
  summary: EditorRevisionSummary
  snapshot: EditorSnapshot
  preview: EditorPreview
  layers?: EditorLayer[]
}

export type EditorState = {
  projectVersion?: number
  initialized: boolean
  currentRevision: number | null
  revisions: EditorRevisionSummary[]
  active: EditorRevisionDetail | null
  layers?: EditorLayer[]
}

export type DraftReplacementRow = {
  key: string
  nodeId?: string
  instance?: string
  assetId: string
  versionId: string
  fromFrame: number
  toFrame: number
  x?: number
  y?: number
  timing?: Pick<EditorReplacement, 'sourceIn' | 'sourceFrames' | 'endMode'> | undefined
}

export type DraftSubtitleRow = {
  key: string
  id?: string
  fromFrame: number
  toFrame: number
  text: string
}

export type EditorDraft = {
  replacements: DraftReplacementRow[]
  subtitles: DraftSubtitleRow[]
}

export type InitEditorForm = {
  sourceAssetId: string
  width: number
  height: number
  fps: number
  frameCount: number
  subtitles: DraftSubtitleRow[]
}
