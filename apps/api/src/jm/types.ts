import type { TourSettings } from './tour/types.ts'
import type { JmJsonObject } from './json-types.ts'
import type { JmGenerationState } from './generation-types.ts'

export type { JmJsonObject, JmJsonValue } from './json-types.ts'

export const JM_WORKBENCH = 'jm' as const
export type JmWorkbench = typeof JM_WORKBENCH

export const JM_MEDIA_ROLES = ['person', 'voice'] as const
export type JmMediaRole = (typeof JM_MEDIA_ROLES)[number]

export const JM_PURPOSES = ['narration', 'tour'] as const
export type JmPurpose = (typeof JM_PURPOSES)[number]

export const JM_MODEL_PURPOSE = 'video.generate' as const
export const JM_SPEECH_PURPOSE = 'speech.transcribe' as const
export const JM_DURATION_SOURCES = ['auto', 'text', 'benchmark'] as const
export type JmDurationSource = (typeof JM_DURATION_SOURCES)[number]

export const JM_SHOOTING_MODES = ['tripod', 'selfie'] as const
export type JmShootingMode = (typeof JM_SHOOTING_MODES)[number]

export type JmFirstSegmentSource = {
  platformVersionId: string
  holderId: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  width: number
  height: number
  boundAt: string
}

export type JmTailFrameCache = {
  platformVersionId: string
  holderId: string
  sourceVersionId: string
  sourceSha256: string
  imageSha256: string
  byteSize: number
  contentType: 'image/png'
  width: number
  height: number
  extractedAt: string
  executionId: string
  actualPts: number
  actualTimeBaseNumerator: number
  actualTimeBaseDenominator: number
}

export type JmTailFrameEvent = {
  event: 'source_bound' | 'source_replaced' | 'extracted' | 'cache_reused' | 'cache_invalidated'
  sourceSha256: string | null
  imageSha256: string | null
  width: number | null
  height: number | null
  reason: string | null
  at: string
}

export type JmTailFrameState = {
  source: JmFirstSegmentSource | null
  cache: JmTailFrameCache | null
  invalidatedAt: string | null
  invalidationReason: string | null
  history: JmTailFrameEvent[]
}

export type JmPromptHistoryEntry = {
  version: number
  segmentIndex: number
  previousOverride: string | null
  previousPrompt: string | null
  nextOverride: string | null
  reason: 'edit' | 'reset'
  actorUserId: string
  at: string
}

export type JmBudgetRequestStatus = 'reserved' | 'review_required' | 'settled' | 'released' | 'cancelled'

export type JmBudgetRequestRecord = {
  idempotencyKey: string
  requestDigest: string
  ledgerTaskKey: string
  reservationId: string | null
  segmentIndex: number
  durationSec: number
  resolution: '480p' | '720p' | '1080p'
  aspectRatio: '9:16'
  mode: 'standard' | 'draft'
  quoteSignature: string
  pricingRuleId: string
  pricingRuleVersion: number
  ratePerSecond: number
  modelProfileKey: string
  modelConfigVersion: number
  modelId: string
  unit: 'provider_fee_micros'
  status: JmBudgetRequestStatus
  estimatedAmount: number
  reservedAmount: number
  settledAmount: number
  reversedAmount: number
  measuredQuantity: number | null
  executionId: string | null
  usageId: string | null
  providerRequestId: string | null
  reviewReason: string | null
  releaseReason: string | null
  createdAt: string
  updatedAt: string
  settledAt: string | null
  releasedAt: string | null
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
  evidence: JmJsonObject
}

export type JmPaceMeasurementStatus = 'succeeded' | 'rejected' | 'failed'

export type JmPaceMeasurementRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  analysisId: string | null
  status: JmPaceMeasurementStatus
  profileKey: string
  speed: number | null
  spokenCharacters: number | null
  effectiveMs: number | null
  errorCode: string | null
  errorMessage: string | null
  evidence: JmJsonObject | null
  createdByUserId: string
  createdAt: string
}

export type JmAllowedProjects = 'all' | string[]

export type JmAuthorization = {
  allowedProjects: JmAllowedProjects
  externalTransmission: boolean
  validUntil: string | null
}

export type JmSegment = JmJsonObject

export type JmLibraryStatus = 'active' | 'deleted'

export type JmLibraryRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  name: string
  purpose: JmPurpose
  authorization: JmAuthorization
  assetRevision: number
  status: JmLibraryStatus
  createdByUserId: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  deletedByUserId: string | null
}

export type JmLibraryAssetRecord = {
  id: string
  libraryId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  role: JmMediaRole
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  platformVersionId: string
  platformUploadId: string | null
  createdAt: string
  updatedAt: string
}

export type JmLibraryUploadRecord = {
  id: string
  libraryId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  role: JmMediaRole
  fileName: string
  contentType: string
  byteSize: number
  status: 'pending' | 'registered'
  platformVersionId: string | null
  sha256: string | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type JmLibrarySettingRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  defaultLibraryId: string | null
  createdAt: string
  updatedAt: string
}

export type JmTaskRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  name: string
  kind: JmPurpose
  script: string
  scene: string
  speed: number
  budget: number
  spent: number
  segments: JmSegment[]
  durationSource: JmDurationSource
  expectedSeconds: number | null
  timing: JmTiming | null
  paceProfile: JmPaceProfile | null
  paceAnalysis: JmPaceAnalysis | null
  tourSettings: TourSettings | null
  shootingMode: JmShootingMode
  wardrobe: string
  tailFrameState: JmTailFrameState | null
  generationState: JmGenerationState | null
  promptHistory: JmPromptHistoryEntry[]
  budgetRequests: JmBudgetRequestRecord[]
  libraryId: string | null
  libraryName: string | null
  materialRevision: string | null
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: JmJsonObject
  createdByUserId: string
  version: number
  roundNumber: number
  roundKey: string
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
  deletedByUserId?: string | null
}

export type JmTaskMediaRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  role: JmMediaRole
  sourceLibraryId: string
  sourceLibraryName: string
  sourceLibraryRevision: number
  platformVersionId: string
  holderId: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  createdAt: string
  updatedAt: string
}

export type JmHoldOutboxRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  platformVersionId: string
  holderId: string
  operation: 'release'
  status: 'pending' | 'done'
  attempts: number
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type JmTaskBenchmarkRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  fileName: string
  contentType: string
  byteSize: number
  status: 'pending' | 'registered'
  platformVersionId: string | null
  sha256: string | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type JmTranscriptionStatus =
  | 'queued'
  | 'normalizing'
  | 'transcribing'
  | 'saving'
  | 'succeeded'
  | 'failed'
  | 'cancelled'

export type JmTranscribeModel = 'small' | 'medium'

export type JmTranscriptionProgressRecord = {
  stage: 'queued' | 'extracting' | 'loading' | 'decoding' | 'saving' | 'complete' | 'failed'
  message: string
  startedAt: string
  stageStartedAt: string
  advancedAt: string
  updatedAt: string
  processedSeconds: number
  totalSeconds: number | null
  percent: number | null
}

export type JmTranscriptionSegmentRecord = {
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

export type JmTranscriptionBackupRecord = {
  fileName: string
  text: string
  createdAt: string
}

export type JmPunctuationChangeRecord = {
  position: number
  from: string
  to: string
  startMs: number | null
  endMs: number | null
  reason: string
}

export type JmTranscriptionTimelineSummaryRecord = {
  schemaVersion: string
  sentenceCount: number
  wordCount: number
  gapCount: number
  repeatedLinesPreserved: true
}

export type JmTranscriptionErrorRecord = { code: string; message: string }

export type JmTranscriptionRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  status: JmTranscriptionStatus
  profileKey: string | null
  parameters: JmJsonObject
  transcribeModel: JmTranscribeModel
  keywords: string
  platformTranscriptionId: string | null
  originalText: string | null
  rawText: string | null
  beforePunctuation: string | null
  segments: JmTranscriptionSegmentRecord[]
  punctuationChanges: JmPunctuationChangeRecord[]
  timelineSummary: JmTranscriptionTimelineSummaryRecord | null
  timeline: JmJsonObject | null
  reviewCount: number
  note: string
  progress: JmTranscriptionProgressRecord | null
  error: JmTranscriptionErrorRecord | null
  backups: JmTranscriptionBackupRecord[]
  createdByUserId: string
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export function taskBenchmarkHolderId(taskId: string): string {
  return `jm-task-benchmark:${taskId}`
}

export function libraryMediaHolderId(libraryId: string, role: JmMediaRole): string {
  return `jm-library:${libraryId}:${role}`
}

export function taskMediaHolderId(taskId: string, role: JmMediaRole): string {
  return `jm-task:${taskId}:${role}`
}

export function taskFirstSegmentHolderId(taskId: string): string {
  return `jm-task:${taskId}:first-segment`
}

export function taskTailFrameHolderId(taskId: string): string {
  return `jm-task:${taskId}:tail-frame`
}
