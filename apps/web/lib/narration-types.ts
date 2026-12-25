import type { ModelCapability } from './model-settings-types.ts'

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
  libraryId: string | null
  libraryName: string | null
  materialRevision: string | null
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: Record<string, unknown>
  media: { person: JmTaskMedia | null; voice: JmTaskMedia | null }
  version: number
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
  createdAt: string
  updatedAt: string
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

export type NarrationCreatePayload = NarrationTaskCore & NarrationTimingFields & { kind: 'narration' }
export type NarrationUpdatePayload = NarrationTaskCore & NarrationTimingFields & { expectedVersion: number }

export type NarrationSegmentInput = { text: string; duration: number }
