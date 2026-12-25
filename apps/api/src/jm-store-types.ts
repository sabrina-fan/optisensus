import type {
  JmAuthorization,
  JmHoldOutboxRecord,
  JmJsonObject,
  JmLibraryAssetRecord,
  JmLibraryRecord,
  JmLibrarySettingRecord,
  JmLibraryUploadRecord,
  JmMediaRole,
  JmPaceAnalysis,
  JmPaceMeasurementRecord,
  JmPaceMeasurementStatus,
  JmPaceProfile,
  JmPurpose,
  JmSegment,
  JmTaskMediaRecord,
  JmTaskRecord,
  JmTiming,
  JmWorkbench,
  JmDurationSource,
} from './jm/types.js'

export type JmScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
}

export type JmProjectScope = JmScope & { projectId: string }

export type JmCreateLibraryStoreInput = {
  id: string
  scope: JmScope
  name: string
  purpose: JmPurpose
  authorization: JmAuthorization
  createdByUserId: string
  now: Date
}

export type JmCreateUploadStoreInput = {
  id: string
  libraryId: string
  role: JmMediaRole
  fileName: string
  contentType: string
  byteSize: number
  scope: JmScope
  createdByUserId: string
  now: Date
}

export type JmCompleteLibraryAssetInput = {
  uploadId: string
  libraryId: string
  role: JmMediaRole
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  platformVersionId: string
  assetId: string
  releaseOutboxId: string
  scope: JmScope
  now: Date
}

type JmCompleteLibraryAssetResult = {
  library: JmLibraryRecord
  asset: JmLibraryAssetRecord
  upload: JmLibraryUploadRecord
}

export type JmApplyLibraryMediaInput = {
  role: JmMediaRole
  platformVersionId: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  releaseOutboxId: string
}

export type JmApplyLibraryTaskInput = {
  taskId: string
  expectedTaskVersion: number
  libraryId: string
  libraryName: string
  libraryRevision: number
  materialRevision: string
  media: readonly JmApplyLibraryMediaInput[]
  scope: JmProjectScope
  now: Date
}

export type JmCreateTaskStoreInput = {
  id: string
  scope: JmProjectScope
  name: string
  kind: JmPurpose
  script: string
  scene: string
  speed: number
  budget: number
  spent: number
  segments: readonly JmSegment[]
  durationSource: JmDurationSource
  expectedSeconds: number | null
  timing: JmTiming | null
  paceProfile: JmPaceProfile | null
  paceAnalysis: JmPaceAnalysis | null
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: JmJsonObject
  createdByUserId: string
  now: Date
}

export type JmUpdateTaskStoreInput = {
  taskId: string
  expectedVersion: number
  scope: JmProjectScope
  name: string
  script: string
  scene: string
  speed: number
  budget: number
  segments?: readonly JmSegment[]
  durationSource?: JmDurationSource
  expectedSeconds?: number | null
  timing?: JmTiming | null
  paceProfile?: JmPaceProfile | null
  paceAnalysis?: JmPaceAnalysis | null
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: JmJsonObject
  now: Date
}

export type JmCreatePaceMeasurementStoreInput = {
  id: string
  taskId: string
  scope: JmProjectScope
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
  now: Date
}

export type JmCalibrateTaskStoreInput = {
  update: JmUpdateTaskStoreInput
  measurement: {
    id: string
    analysisId: string
    profileKey: string
    speed: number
    spokenCharacters: number | null
    effectiveMs: number | null
    evidence: JmJsonObject | null
    createdByUserId: string
    now: Date
  }
}

export type JmStore = {
  createLibrary(input: JmCreateLibraryStoreInput): Promise<JmLibraryRecord>
  libraryById(id: string, scope: JmScope): Promise<JmLibraryRecord | null>
  librariesFor(scope: JmScope, status: JmLibraryRecord['status']): Promise<JmLibraryRecord[]>
  assetsForLibraries(scope: JmScope, libraryIds: readonly string[]): Promise<JmLibraryAssetRecord[]>
  assetFor(libraryId: string, role: JmMediaRole, scope: JmScope): Promise<JmLibraryAssetRecord | null>
  renameLibrary(id: string, name: string, scope: JmScope, now: Date): Promise<JmLibraryRecord>
  deleteLibrary(id: string, scope: JmScope, userId: string, now: Date): Promise<JmLibraryRecord>
  restoreLibrary(id: string, scope: JmScope, now: Date): Promise<JmLibraryRecord>
  settingsFor(scope: JmScope): Promise<JmLibrarySettingRecord | null>
  setDefaultLibrary(scope: JmScope, libraryId: string | null, now: Date): Promise<JmLibrarySettingRecord>
  createUpload(input: JmCreateUploadStoreInput): Promise<JmLibraryUploadRecord>
  uploadById(uploadId: string, libraryId: string, scope: JmScope): Promise<JmLibraryUploadRecord | null>
  completeLibraryAsset(input: JmCompleteLibraryAssetInput): Promise<JmCompleteLibraryAssetResult>
  pendingOutbox(scope: JmScope): Promise<JmHoldOutboxRecord[]>
  markOutboxDone(id: string, now: Date): Promise<void>
  markOutboxAttempt(id: string, now: Date): Promise<void>
  createTask(input: JmCreateTaskStoreInput): Promise<JmTaskRecord>
  taskById(taskId: string, scope: JmProjectScope): Promise<JmTaskRecord | null>
  tasksFor(scope: JmProjectScope): Promise<JmTaskRecord[]>
  taskMediaFor(taskId: string, scope: JmProjectScope): Promise<JmTaskMediaRecord[]>
  taskMediaForProject(scope: JmProjectScope): Promise<JmTaskMediaRecord[]>
  updateTask(input: JmUpdateTaskStoreInput): Promise<JmTaskRecord>
  applyPaceCalibration(
    input: JmCalibrateTaskStoreInput,
  ): Promise<{ task: JmTaskRecord; measurement: JmPaceMeasurementRecord }>
  createPaceMeasurement(input: JmCreatePaceMeasurementStoreInput): Promise<JmPaceMeasurementRecord>
  paceMeasurementsFor(taskId: string, scope: JmProjectScope): Promise<JmPaceMeasurementRecord[]>
  applyLibraryToTask(
    input: JmApplyLibraryTaskInput,
  ): Promise<{ task: JmTaskRecord; media: JmTaskMediaRecord[] }>
  disconnect(): Promise<void>
}
