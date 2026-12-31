export type JmTranscriptionStatus =
  | 'queued'
  | 'normalizing'
  | 'transcribing'
  | 'saving'
  | 'succeeded'
  | 'failed'
  | 'cancelled'

export type JmTranscribeModel = 'small' | 'medium'

export type JmBenchmark = {
  durationSeconds: number | null
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  createdAt: string
  updatedAt: string
}

export type JmBenchmarkUploadGrant = {
  url: string
  method: string
  expiresAt: string
}

export type JmBenchmarkUploadTicket = {
  uploadId: string
  fileName: string
  contentType: string
  byteSize: number
  partSizeBytes: number
  partCount: number
  uploadedParts?: unknown
  uploadGrant: JmBenchmarkUploadGrant
}

export type JmTranscriptionProgressStage =
  | 'queued'
  | 'extracting'
  | 'loading'
  | 'decoding'
  | 'saving'
  | 'complete'
  | 'failed'

export type JmTranscriptionProgress = {
  stage: JmTranscriptionProgressStage
  message: string
  startedAt: string
  stageStartedAt: string
  advancedAt: string
  updatedAt: string
  processedSeconds: number
  totalSeconds: number | null
  percent: number | null
}

export type JmTranscriptionSegment = {
  index: number
  text: string
  rawText: string
  beginMs: number | null
  endMs: number | null
  needsReview: boolean
  reasons: string[]
  uncertainWords: string[]
  timingGap: boolean
  timingReason: string | null
}

export type JmPunctuationChange = {
  position: number
  from: string
  to: string
  startMs: number | null
  endMs: number | null
  reason: string
}

export type JmTranscriptionBackup = {
  fileName: string
  text: string
  createdAt: string
}

export type JmTranscriptionTimelineSummary = {
  schemaVersion: string
  sentenceCount: number
  wordCount: number
  gapCount: number
  repeatedLinesPreserved: boolean
}

export type JmTranscriptionError = {
  code: string
  message: string
}

export type JmTranscriptionView = {
  status: JmTranscriptionStatus
  transcriptionId: string | null
  profileKey: string | null
  parameters: Record<string, unknown>
  transcribeModel: JmTranscribeModel
  keywords: string
  progress: JmTranscriptionProgress | null
  originalText: string | null
  rawText: string | null
  beforePunctuation: string | null
  segments: JmTranscriptionSegment[]
  punctuationChanges: JmPunctuationChange[]
  timelineSummary: JmTranscriptionTimelineSummary | null
  reviewCount: number
  note: string
  error: JmTranscriptionError | null
  backups: JmTranscriptionBackup[]
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type JmTranscriptionState = {
  transcription: JmTranscriptionView | null
  benchmark: JmBenchmark | null
}

export type JmPunctuationPreview = {
  text: string
  changed: boolean
  note: string
  changes: JmPunctuationChange[]
}

export type JmReadGrant = {
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

export type JmTranscribePayload = {
  modelProfileKey: string
  modelParameters: Record<string, unknown>
  transcribeModel: JmTranscribeModel
  keywords: string
}
