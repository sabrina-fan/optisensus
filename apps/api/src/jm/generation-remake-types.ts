export type RemakeBlockerView = {
  code: string
  message: string
}

export type RemakeCurrentVersionView = {
  versionId: string
  versionNumber: number
  sha256: string
  fileName: string
  contentType: string
  byteSize: number
}

export type RemakeOtherSegmentView = {
  segmentIndex: number
  activeVersionId: string | null
  versionNumber: number | null
  sha256: string | null
  fileName: string | null
  byteSize: number | null
  unchanged: true
}

export type RemakeStaleSegmentView = {
  segmentIndex: number
  composedVersionNumber: number
  activeVersionNumber: number | null
}

export type RemakeCompositionRelationView = {
  latestCompositionId: string | null
  latestVersionNumber: number | null
  latestStatus: 'current' | 'historical' | null
  latestHistoricalReason: 'segment_changed' | 'superseded' | null
  latestStaleSegments: RemakeStaleSegmentView[]
  afterStatus: 'current' | 'historical' | null
  afterHistoricalReason: 'segment_changed' | 'superseded' | null
  afterStaleSegments: RemakeStaleSegmentView[]
  becomesHistorical: boolean
}

export type RemakePlanView = {
  resolution: '480p' | '720p' | '1080p'
  aspectRatio: '9:16'
  durationSec: number
  mode: 'standard' | 'draft'
  prompt: string
}

export type RemakeModelView = {
  profileKey: string
  configVersion: number
  modelId: string
}

export type RemakeCostView = {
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

export type RemakePreviewView = {
  taskId: string
  taskVersion: number
  segmentIndex: number
  eligible: boolean
  blockers: RemakeBlockerView[]
  currentVersion: RemakeCurrentVersionView | null
  nextVersionNumber: number
  relation: 'replace_active_keep_history'
  otherSegments: RemakeOtherSegmentView[]
  plan: RemakePlanView | null
  model: RemakeModelView | null
  cost: RemakeCostView
  composition: RemakeCompositionRelationView | null
  previewSignature: string
}
