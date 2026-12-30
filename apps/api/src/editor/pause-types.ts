export const EDITOR_PAUSE_NOISE_DB = -45
export const EDITOR_PAUSE_MIN_DURATION_MS = 620
export const EDITOR_PAUSE_PADDING_MS = 200
export const EDITOR_PAUSE_MIN_CLIP_MS = 200
export const EDITOR_PAUSE_EDGE_GUARD_MS = 300
export const EDITOR_PAUSE_MIN_GAP_MS = 350
export const EDITOR_PAUSE_MAX_CUT_POINTS = 100
export const EDITOR_PAUSE_PROFILE_KEY = 'analysis-default'
export const EDITOR_PAUSE_ANALYSIS_ID = /^pta_[A-Za-z0-9._:-]{1,64}$/u
export const EDITOR_PAUSE_CUT_ID = /^ptc_[A-Za-z0-9._:-]{1,96}$/u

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

export type EditorPauseTrimAppliedCut = {
  id: string
  silenceStartMs: number
  silenceEndMs: number
  cutStartMs: number
  cutEndMs: number
  fromFrame: number
  toFrame: number
}

export type EditorPauseTrimSnapshot = {
  enabled: boolean
  analysisId?: string
  appliedCutIds: string[]
  cuts: EditorPauseTrimAppliedCut[]
}

export type EditorPauseTrimRequest = {
  enabled: boolean
  analysisId?: string
  confirmedCutPointIds?: string[]
}

export type EditorPauseTrimCutView = EditorPauseTrimAppliedCut & {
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

type EditorPauseTrimAnalysisScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  projectId: string
}

export type EditorPauseTrimAnalysisRecord = {
  id: string
  scope: EditorPauseTrimAnalysisScope
  sourceAssetId: string
  sourceVersionId: string
  sourceDurationMs: number
  speechAnalysisId: string
  options: EditorPauseTrimOptions
  evidence: EditorPauseTrimEvidence
  cutPoints: EditorPauseTrimCutPoint[]
  createdByUserId: string
  createdAt: string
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
