export type JmRole = 'person' | 'voice'

export type JmAuthorizationInput = {
  allowedProjects: 'all' | string[]
  externalTransmission: boolean
  validUntil: string | null
}

type JmMediaView = {
  role: JmRole
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  createdAt: string
  updatedAt: string
}

export type JmLibraryView = {
  pace_profile: JmPaceProfileView | null
  id: string
  name: string
  purpose: string
  authorization: JmAuthorizationInput
  assetRevision: number
  ready: boolean
  media: { person: JmMediaView | null; voice: JmMediaView | null }
  createdAt: string
  updatedAt: string
}

export type JmLibraryTrashView = { id: string; name: string; deletedAt: string }

export type JmTaskMediaView = JmMediaView & {
  sourceLibraryId: string
  sourceLibraryName: string
  sourceLibraryRevision: number
}

type JmTimingView = {
  source: string
  total_seconds: number
  segments: number
  speech_rate: number
}

export type JmPaceProfileView = {
  speed: number
  sample_seconds: number
  spoken_characters: number
  source: string
  note: string
  analysis_id: string
  profile_key: string
}

export type JmPaceAnalysisView = {
  analysis_id: string
  profile_key: string
  evidence: Record<string, unknown>
}

export type JmPaceMeasurementView = {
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

export type JmTaskView = {
  credit_budget?: number | null
  id: string
  projectId: string
  name: string
  kind: string
  script: string
  scene: string
  speed: number
  budget: number
  spent: number
  segments: Record<string, unknown>[]
  duration_source: 'auto' | 'text' | 'benchmark'
  expected_seconds: number | null
  timing: JmTimingView | null
  pace_profile: JmPaceProfileView | null
  pace_analysis: JmPaceAnalysisView | null
  shooting_mode: string
  wardrobe: string
  libraryId: string | null
  libraryName: string | null
  materialRevision: string | null
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: Record<string, unknown>
  media: { person: JmTaskMediaView | null; voice: JmTaskMediaView | null }
  version: number
  round_number: number
  round_key: string
  createdAt: string
  updatedAt: string
}

export type JmTaskSummaryView = {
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
  createdAt: string
  updatedAt: string
}

type JmModelParameterField = {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'enum'
  required: boolean
  default?: unknown
  min?: number
  max?: number
  minLength?: number
  maxLength?: number
  enum?: string[]
}

export type JmModelView = {
  profileKey: string
  purpose: string
  displayName: string
  provider: string
  modelId: string
  capabilities: string[]
  configVersion: number
  parameters: Record<string, JmModelParameterField>
  rateLimit: { maxRequests: number; windowMs: number } | null
  available: boolean
  unavailableReason: string | null
  authorization: { state: 'active' | 'revoked'; authorized: boolean; expiresAt: string | null }
}

type JmBudgetAccountView = {
  model: string
  unit: string
  limitAmount: number
  reservedAmount: number
  settledAmount: number
  reversedAmount: number
  availableAmount: number
  version: number
  updatedAt: string
}

export type JmBudgetView = {
  totals: {
    limitAmount: number
    reservedAmount: number
    settledAmount: number
    reversedAmount: number
    availableAmount: number
  }
  accounts: JmBudgetAccountView[]
}

export type JmModelsView = {
  purpose: string
  models: JmModelView[]
  budget: JmBudgetView
}

export type JmGenerateView = {
  status: 'ok'
  ready: boolean
  task: JmTaskView
  model: JmModelView
  message: string
}

export type JmUploadView = {
  uploadId: string
  libraryId: string
  role: JmRole
  status: string
  fileName: string
  contentType: string
  byteSize: number
  retentionClass: string
  partSizeBytes: number
  partCount: number
  uploadedParts: { partNumber: number; byteSize: number; sha256: string }[]
  expiresAt: string
  graceUntil: string
  uploadGrant?: { url: string; method: string; expiresAt: string }
  versionId?: string
}

export type JmUploadRecordView = {
  uploadId: string
  libraryId: string
  role: JmRole
  status: 'pending' | 'registered'
  fileName: string
  contentType: string
  byteSize: number
  createdAt: string
  updatedAt: string
}

export type JmReadGrantView = {
  url: string
  method: string
  expiresAt: string
  purpose: 'preview' | 'transfer'
  versionId: string
}

export type JmLibraryList = { defaultLibraryId: string | null; libraries: JmLibraryView[] }

export type UploadMediaInput = {
  role: JmRole
  fileName: string
  contentType: string
  bytes: Buffer
}

type JmTaskDeletionTraceView = {
  action: 'deleted' | 'restored' | 'purged'
  at: string
  version: number
}

export type JmTaskTrashEntryView = {
  id: string
  projectId: string
  name: string
  deletedAt: string
  version: number
  summary: JmTaskSummaryView
  trace: JmTaskDeletionTraceView[]
}

type JmCleanupReportView = {
  scanned: number
  markedVersions: number
  deletedVersions: number
  deletedObjects: number
  cleanedUploads: number
  cleanedWrites: number
  retained: number
}

export type JmPurgeResultView = {
  taskId: string
  alreadyPurged: boolean
  releasedHolds: number
  cleanup: JmCleanupReportView | null
  purgedAt: string
}
