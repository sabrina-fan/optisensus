import type { JmBenchmarkUploadTicket, JmReadGrant } from './jm-transcription-types.ts'

export type JmSegmentReviewStatus = 'reviewing' | 'passed' | 'review'

export type JmSegmentReviewState = 'unreviewed' | 'reviewing' | 'review' | 'passed' | 'confirmed'

export type JmSegmentReviewsTaskStatus = 'draft' | 'reviewing' | 'review' | 'complete'

export type JmSegmentCheckStatus = 'passed' | 'review' | 'confirmed'

export type JmSegmentReviewPolicy = {
  fileAsrProfileKey?: string
  silence: { noiseDb: number; minDurationMs: number }
  gapThresholdMs: number
  assessmentVersion: number
  note: string
}

export type JmSegmentCheck = {
  status?: JmSegmentCheckStatus
  coverage?: number
  tailCoverage?: number
  silences?: [number, number][]
  reasons?: string[]
  recognizedText?: string
  normalizedText?: string
  missedWords?: string[]
  assessmentVersion?: number
  openingActivitySeconds?: number
  duration?: number
  note?: string
  medianPitchHz?: number | null
  referencePitchHz?: number | null
  voiceNotice?: string
  manualConfirmedAt?: string
}

export type JmSegmentConfirmation = {
  versionId: string
  confirmedAt: string
}

export type JmSegmentReviewView = {
  parameters: Record<string, unknown>
  reviewId: string
  versionId: string
  status: JmSegmentReviewStatus
  trigger: 'manual' | 'initial'
  profileKey: string
  analysisProfileKey: string
  transcriptionId: string | null
  analysisId: string | null
  check: JmSegmentCheck | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type JmSegmentVersionView = {
  versionId: string
  segmentIndex: number
  versionNumber: number
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  isActive: boolean
  createdAt: string
  updatedAt: string
  reviews: JmSegmentReviewView[]
  confirmation: JmSegmentConfirmation | null
}

export type JmSegmentReviewSegmentView = {
  recovery: 'pending' | 'analysisRequired' | 'foreign' | 'unverified' | null
  index: number
  text: string
  openingActivitySeconds: number
  activeVersionId: string | null
  versionNumber: number | null
  state: JmSegmentReviewState
  automatedStatus: JmSegmentReviewStatus | null
  latestReview: JmSegmentReviewView | null
  check: JmSegmentCheck | null
  confirmation: JmSegmentConfirmation | null
  versions: JmSegmentVersionView[]
}

export type JmSegmentReviewBlocker = {
  segmentIndex: number | null
  code: 'missing_video' | 'review_required' | 'reviewing' | 'missing_segments'
  message: string
}

export type JmSegmentReviewsState = {
  policy: JmSegmentReviewPolicy
  taskId: string
  taskStatus: JmSegmentReviewsTaskStatus
  ready: boolean
  blockers: JmSegmentReviewBlocker[]
  segments: JmSegmentReviewSegmentView[]
}

export type JmSegmentReviewStartResult = {
  state: JmSegmentReviewsState
  review: JmSegmentReviewView | null
}

export type JmSegmentReviewPayload = {
  resumeReviewId?: string
  retryAnalysis?: true
  modelProfileKey: string
  modelParameters: Record<string, unknown>
  analysisProfileKey?: string
}

export type JmSegmentUploadTicket = JmBenchmarkUploadTicket

export type JmSegmentReadGrant = JmReadGrant
