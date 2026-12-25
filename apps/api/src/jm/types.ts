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

export type JmJsonValue = null | boolean | number | string | JmJsonValue[] | { [key: string]: JmJsonValue }

export type JmJsonObject = { [key: string]: JmJsonValue }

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
  libraryId: string | null
  libraryName: string | null
  materialRevision: string | null
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: JmJsonObject
  createdByUserId: string
  version: number
  createdAt: string
  updatedAt: string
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

export const JM_SPEECH_ANALYZE_PURPOSE = 'speech.analyze' as const

export type JmSegmentUploadRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  segmentIndex: number
  fileName: string
  contentType: string
  byteSize: number
  status: 'pending' | 'registered'
  versionId: string | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type JmSegmentVersionRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  segmentIndex: number
  versionNumber: number
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  platformVersionId: string
  holderId: string
  uploadId: string
  isActive: boolean
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type JmSegmentReviewStatus = 'reviewing' | 'passed' | 'review'

export type JmSegmentReviewRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  segmentIndex: number
  versionId: string
  status: JmSegmentReviewStatus
  reviewTrigger: 'manual' | 'initial'
  profileKey: string
  modelParameters: JmJsonObject
  analysisProfileKey: string
  analysisParameters: JmJsonObject
  platformTranscriptionId: string | null
  platformAnalysisId: string | null
  check: JmJsonObject | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type JmSegmentConfirmationRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  segmentIndex: number
  versionId: string
  confirmedByUserId: string
  confirmedAt: string
  createdAt: string
  updatedAt: string
}

export function taskSegmentHolderId(taskId: string, segmentIndex: number, platformVersionId: string): string {
  return `jm-segment:${taskId}:${segmentIndex}:${platformVersionId}`
}
