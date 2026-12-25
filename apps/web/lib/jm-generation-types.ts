export type JmGenerationMode = 'generate' | 'replace'

export type JmGenerationAttemptStatus =
  | 'submitting'
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'uncertain'
  | 'cancelled'
  | 'stopped'
  | 'superseded'

export type JmGenerationReferenceRole =
  | 'reference'
  | 'first_frame'
  | 'last_frame'
  | 'video_reference'
  | 'audio_reference'

export type JmGenerationReferenceLabel =
  | 'person'
  | 'voice'
  | 'tail_frame'
  | 'previous_segment'
  | 'product'
  | 'wardrobe'
  | 'first_segment_wardrobe'

export type JmGenerationReference = {
  role: JmGenerationReferenceRole
  label: JmGenerationReferenceLabel
  platformVersionId: string
  digest: string
  mediaType: string
  segmentIndex?: number
  referenceId?: string
  referenceRevision?: number
  extractionId?: string
  holderId?: string
  sourceVersionId?: string
  cropVersion?: string
}

export type JmGenerationContinuity = {
  outfitMode: string
  outfitCustom: string
  previousOutfitMode: string | null
  previousOutfitCustom: string | null
  sameOutfit: boolean
  previousSegmentIndex: number | null
  previousVersionId: string | null
  referenceIncluded: boolean
}

export type JmGenerationArtifact = {
  platformVersionId: string
  digest: string
  mediaType: string
  byteSize: number
  width: number
  height: number
  durationMs: number | null
}

export type JmGenerationAttempt = {
  attemptId: string
  segmentIndex: number
  mode: JmGenerationMode
  status: JmGenerationAttemptStatus
  resolution: '480p' | '720p' | '1080p'
  aspectRatio: '9:16'
  profileKey: string
  configVersion: number
  modelId: string
  durationSec: number
  prompt: string
  parameters: Record<string, unknown>
  references: JmGenerationReference[]
  continuity: JmGenerationContinuity | null
  invocationId: string | null
  providerRequestId: string | null
  idempotencyKey: string
  errorCode: string | null
  errorMessage: string | null
  stopRequested: boolean
  versionId: string | null
  versionNumber: number | null
  artifact: JmGenerationArtifact | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type JmGenerationView = {
  taskId: string
  taskVersion: number
  stopped: boolean
  stoppedAt: string | null
  stopReason: string | null
  activeAttemptId: string | null
  attempts: JmGenerationAttempt[]
}

export type JmGenerationSubmitResult = {
  replayed: boolean
  generation: JmGenerationView
  attempt: JmGenerationAttempt
}

export type JmGenerationRefreshResult = {
  generation: JmGenerationView
  attempt: JmGenerationAttempt
}

export type JmGenerationStopResult = {
  generation: JmGenerationView
  attempt: JmGenerationAttempt | null
}
