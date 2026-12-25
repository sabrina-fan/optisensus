import type { ModelCapability } from './model-settings-types.ts'
import type { JmTourTaskSummary, TourSettings } from './narration-tour-types.ts'

export type JmRole = 'person' | 'voice'

export type JmAuthorization = {
  allowedProjects: 'all' | string[]
  externalTransmission: boolean
  validUntil: string | null
}

export type JmMedia = {
  role: JmRole
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  createdAt: string
  updatedAt: string
}

export type JmLibrary = {
  id: string
  name: string
  purpose: string
  authorization: JmAuthorization
  assetRevision: number
  ready: boolean
  media: { person: JmMedia | null; voice: JmMedia | null }
  createdAt: string
  updatedAt: string
}

export type JmLibraries = { defaultLibraryId: string | null; libraries: JmLibrary[] }

export type JmTaskMedia = JmMedia & {
  sourceLibraryId: string
  sourceLibraryName: string
  sourceLibraryRevision: number
}

export type JmDurationSource = 'auto' | 'text' | 'benchmark'
export type JmShootingMode = 'tripod' | 'selfie'

export type JmTailFrameEvent = {
  event: 'source_bound' | 'source_replaced' | 'extracted' | 'cache_reused' | 'cache_invalidated'
  sourceSha256: string | null
  imageSha256: string | null
  width: number | null
  height: number | null
  reason: string | null
  at: string
}

export type JmTailFrameView = {
  source: {
    file_name: string
    content_type: string
    byte_size: number
    sha256: string
    width: number
    height: number
    bound_at: string
  } | null
  cache: {
    content_type: 'image/png'
    byte_size: number
    image_sha256: string
    source_sha256: string
    width: number
    height: number
    extracted_at: string
    actual_pts: number
    time_base_numerator: number
    time_base_denominator: number
  } | null
  cache_ready: boolean
  invalidated_at: string | null
  invalidation_reason: string | null
  history: JmTailFrameEvent[]
}

export type JmPromptSegment = {
  index: number
  text: string
  duration: number
  speech_rate: number | null
  manual: boolean
  status: string
  prompt: string
  prompt_override: string | null
  auto_prompt: string
  is_custom: boolean
  utf16_length: number
  code_point_length: number
  remaining_utf16: number
  uses_first_segment_tail_frame: boolean
  editable: boolean
}

export type JmApiLimitComparison = {
  local: {
    min_duration_sec: number
    max_duration_sec: number
    integer_duration: boolean
    prompt_max_utf16: number
    provider_web_max_utf16: number
    tail_frame_format: string
    tail_frame_min_width: number
    tail_frame_min_height: number
    aspect_ratio: string
    first_segment_resolution: string
    following_segment_resolution: string
  }
  simulator: {
    source: string
    min_duration_sec: number
    max_duration_sec: number
    integer_duration: boolean
    prompt_max_utf16: number | null
    supported_resolutions: string[]
    supported_aspect_ratios: string[]
    portrait_480p_pixels: number[]
    portrait_720p_pixels: number[]
  }
  selected_model: {
    profile_key: string
    display_name: string
    config_version: number
    prompt_max_length: number | null
    min_duration_sec: number | null
    max_duration_sec: number | null
  } | null
  live_api: { status: string; note: string }
  differences: string[]
}

export type JmPromptHistoryEntry = {
  version: number
  segmentIndex: number
  previousOverride: string | null
  previousPrompt: string | null
  nextOverride: string | null
  reason: 'edit' | 'reset'
  at: string
}

export type JmTaskPrompts = {
  task: JmTask
  segments: JmPromptSegment[]
  shooting_mode: JmShootingMode
  wardrobe: string
  effective_wardrobe: string
  limits: JmApiLimitComparison
  tail_frame: JmTailFrameView
  prompt_history: JmPromptHistoryEntry[]
}

export type JmTailFrameResult = {
  task: JmTask
  tail_frame: JmTailFrameView
  cache_hit: boolean
}

export type JmFirstSegmentUpload = {
  uploadId: string
  status: string
  fileName: string
  contentType: string
  byteSize: number
  partSizeBytes: number
  partCount: number
  uploadGrant?: { url: string; method: string; expiresAt: string }
}

export type JmFirstSegmentCompleteResult = {
  task: JmTask
  tail_frame: JmTailFrameView
  cache_invalidated: boolean
}

export type JmReadGrant = {
  url: string
  method: string
  expiresAt: string
  purpose: 'preview' | 'transfer'
  versionId: string
}

export type JmTiming = {
  source: string
  total_seconds: number
  segments: number
  speech_rate: number
}

export type JmPaceProfile = {
  speed: number
  sample_seconds: number
  spoken_characters: number
  source: string
  note: string
  analysis_id: string
  profile_key: string
}

export type JmPaceAnalysis = {
  analysis_id: string
  profile_key: string
  evidence: Record<string, unknown>
}

export type JmTaskSegment = Record<string, unknown> & {
  index?: number
  text?: string
  duration?: number
  speech_rate?: number
  manual?: boolean
}

export type JmPaceMeasurement = {
  id: string
  taskId: string
  analysisId: string | null
  status: 'succeeded' | 'rejected' | 'failed'
  profileKey: string
  speed: number | null
  spokenCharacters: number | null
  effectiveMs: number | null
  errorCode: string | null
  errorMessage: string | null
  createdAt: string
}

export type JmTask = {
  id: string
  projectId: string
  name: string
  kind: string
  script: string
  scene: string
  speed: number
  budget: number
  spent: number
  segments: JmTaskSegment[]
  duration_source: JmDurationSource
  expected_seconds: number | null
  timing: JmTiming | null
  pace_profile: JmPaceProfile | null
  pace_analysis: JmPaceAnalysis | null
  shooting_mode: JmShootingMode
  wardrobe: string
  tail_frame: JmTailFrameView | null
  libraryId: string | null
  libraryName: string | null
  materialRevision: string | null
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: Record<string, unknown>
  tour_settings: TourSettings | null
  tour: JmTourTaskSummary
  media: { person: JmTaskMedia | null; voice: JmTaskMedia | null }
  version: number
  round_number: number
  round_key: string
  createdAt: string
  updatedAt: string
}

export type JmTaskSummary = {
  id: string
  projectId: string
  name: string
  kind: string
  scriptLength: number
  sceneLength: number
  speed: number
  budget: number
  spent: number
  version: number
  libraryId: string | null
  libraryName: string | null
  modelProfileKey: string | null
  modelConfigVersion: number | null
  media: { person: boolean; voice: boolean }
  round_number: number
  round_key: string
  createdAt: string
  updatedAt: string
}

export type JmTaskDeletionAction = 'deleted' | 'restored' | 'purged'

export type JmTaskTrashTrace = {
  action: JmTaskDeletionAction
  at: string
  version: number
}

export type JmTaskTrashEntry = {
  id: string
  projectId: string
  name: string
  deletedAt: string
  version: number
  summary: JmTaskSummary
  trace: JmTaskTrashTrace[]
}

export type JmCleanupReport = {
  scanned: number
  markedVersions: number
  deletedVersions: number
  deletedObjects: number
  cleanedUploads: number
  cleanedWrites: number
  retained: number
}

export type JmPurgeResult = {
  taskId: string
  alreadyPurged: boolean
  releasedHolds: number
  cleanup: JmCleanupReport | null
  purgedAt: string
}

export type JmBudgetTotals = {
  limitAmount: number
  reservedAmount: number
  settledAmount: number
  reversedAmount: number
  availableAmount: number
}

export type JmBudgetAccount = JmBudgetTotals & {
  model: string
  unit: string
  version: number
  updatedAt: string
}

export type JmBudget = { totals: JmBudgetTotals; accounts: JmBudgetAccount[] }

export type JmModels = {
  purpose: string
  models: ModelCapability[]
  budget: JmBudget
}

export type JmGenerateResult = {
  ready: true
  task: JmTask
  model: ModelCapability
  message: string
}

export type NarrationNotice = { tone: 'ok' | 'error'; text: string }

export type NarrationTaskCore = {
  name: string
  script: string
  scene: string
  speed: number
  budget: number
  modelProfileKey: string | null
  modelParameters: Record<string, unknown>
}

export type NarrationTimingFields = {
  duration_source?: JmDurationSource
  expected_seconds?: number | null
}

export type NarrationCreatePayload = NarrationTaskCore &
  NarrationTimingFields & {
    kind: 'narration' | 'tour'
    tour_settings?: TourSettings
  }
export type NarrationUpdatePayload = NarrationTaskCore &
  NarrationTimingFields & {
    expectedVersion: number
    tour_settings?: TourSettings
    shooting_mode?: JmShootingMode
    wardrobe?: string
    segments?: NarrationSegmentInput[]
    prompt_edits?: { index: number; text: string }[]
  }

export type NarrationSegmentInput = { text: string; duration: number }
