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
  | 'location'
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
  reservedAmount?: number | null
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
  activeJimeng?: true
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

export type JmRemakeBlocker = {
  code: string
  message: string
}

export type JmRemakeCurrentVersion = {
  versionId: string
  versionNumber: number
  sha256: string
  fileName: string
  contentType: string
  byteSize: number
}

export type JmRemakeOtherSegment = {
  segmentIndex: number
  activeVersionId: string | null
  versionNumber: number | null
  sha256: string | null
  fileName: string | null
  byteSize: number | null
  unchanged: true
}

export type JmRemakeStaleSegment = {
  segmentIndex: number
  composedVersionNumber: number
  activeVersionNumber: number | null
}

export type JmRemakeHistoricalReason = 'segment_changed' | 'superseded'

export type JmRemakeCompositionRelation = {
  latestCompositionId: string | null
  latestVersionNumber: number | null
  latestStatus: 'current' | 'historical' | null
  latestHistoricalReason: JmRemakeHistoricalReason | null
  latestStaleSegments: JmRemakeStaleSegment[]
  afterStatus: 'current' | 'historical' | null
  afterHistoricalReason: JmRemakeHistoricalReason | null
  afterStaleSegments: JmRemakeStaleSegment[]
  becomesHistorical: boolean
}

export type JmRemakePlan = {
  resolution: '480p' | '720p' | '1080p'
  aspectRatio: '9:16'
  durationSec: number
  mode: 'standard' | 'draft'
  prompt: string
}

export type JmRemakeModel = {
  profileKey: string
  configVersion: number
  modelId: string
}

export type JmRemakeCost = {
  price_source?: 'unknown'
  currency?: 'CNY'
  unit: 'provider_fee_micros'
  additionalEstimatedAmount: number | null
  pricingStatus: 'configured' | 'unverified'
  pricingRuleId: string | null
  pricingRuleVersion: number | null
  ratePerSecond: number | null
  taskBudget: number
  committedAmount: number
  remainingBefore: number
  remainingAfter: number | null
  accountAvailableBefore: number | null
  accountAvailableAfter: number | null
  shortfall: number
  accountShortfall: number
}

export type JmRemakePreview = {
  taskId: string
  taskVersion: number
  segmentIndex: number
  eligible: boolean
  blockers: JmRemakeBlocker[]
  currentVersion: JmRemakeCurrentVersion | null
  nextVersionNumber: number
  relation: 'replace_active_keep_history'
  otherSegments: JmRemakeOtherSegment[]
  plan: JmRemakePlan | null
  model: JmRemakeModel | null
  cost: JmRemakeCost
  composition: JmRemakeCompositionRelation | null
  previewSignature: string
}
