import type {
  JmBudgetRequestRecord,
  JmHoldOutboxRecord,
  JmJsonObject,
  JmLibraryAssetRecord,
  JmLibraryRecord,
  JmLibrarySettingRecord,
  JmLibraryUploadRecord,
  JmMediaRole,
  JmPaceAnalysis,
  JmPaceMeasurementRecord,
  JmPaceProfile,
  JmPromptHistoryEntry,
  JmPurpose,
  JmSegment,
  JmShootingMode,
  JmTailFrameState,
  JmTaskBenchmarkRecord,
  JmTaskMediaRecord,
  JmTaskRecord,
  JmTiming,
  JmTranscriptionErrorRecord,
  JmTranscriptionProgressRecord,
  JmTranscriptionRecord,
  JmTranscriptionSegmentRecord,
  JmPunctuationChangeRecord,
  JmTranscriptionTimelineSummaryRecord,
  JmTranscribeModel,
  JmDurationSource,
} from './jm/types.js'
import type {
  JmApplyReferenceBindingInput,
  JmApplyWardrobeExtractionInput,
  JmAppearanceCopyRecord,
  JmCreateAppearanceCopyStoreInput,
  JmCreateReferenceUploadStoreInput,
  JmReferenceUploadRecord,
  JmRemoveReferenceStoreInput,
  JmTaskReferenceRecord,
  JmWardrobeExtractionRecord,
} from './jm/reference-types.js'
import type {
  JmSegmentConfirmationRecord,
  JmSegmentReviewRecord,
  JmSegmentUploadRecord,
  JmSegmentVersionRecord,
} from './jm/segment-types.js'
import type { JmCreateFinalCompositionStoreInput, JmFinalCompositionRecord } from './jm/composition-types.js'
import type { JmTourOperationRecord, JmTourRouteVersionRecord } from './jm/tour-records.js'
import type { TourSettings } from './jm/tour/types.js'
import type {
  JmCreatePaceMeasurementStoreInput,
  JmTaskBudgetTx,
  JmUpdateTailFrameStoreInput,
} from './jm-store-task-aux-types.js'
import type { JmProjectScope, JmScope } from './jm-store-scope-types.js'
import type {
  JmBeginSegmentReviewStoreInput,
  JmCompleteSegmentReviewStoreInput,
  JmCompleteSegmentUploadStoreInput,
  JmConfirmSegmentStoreInput,
  JmCreateSegmentUploadStoreInput,
  JmRestoreSegmentVersionStoreInput,
} from './jm-store-segment-input-types.js'
import type { JmTourInitialStateStoreInput, JmTourUpdateStoreInput } from './jm-store-tour-types.js'
import type { JmGenerationState } from './jm/generation-types.js'
import type { JmTaskGenerationTx } from './jm-store-generation-types.js'
import type { JmRecycleStore } from './jm-store-recycle-contract.js'
import type { JmRoundStore } from './jm-store-round-contract.js'
export type {
  JmCreatePaceMeasurementStoreInput,
  JmTailFrameReleaseItem,
  JmTaskBudgetTx,
  JmUpdateTailFrameStoreInput,
} from './jm-store-task-aux-types.js'
export type { JmProjectScope, JmScope } from './jm-store-scope-types.js'
export type {
  JmBeginSegmentReviewStoreInput,
  JmCompleteSegmentReviewStoreInput,
  JmCompleteSegmentUploadStoreInput,
  JmConfirmSegmentStoreInput,
  JmCreateSegmentUploadStoreInput,
  JmRestoreSegmentVersionStoreInput,
} from './jm-store-segment-input-types.js'
export type { JmTourUpdateStoreInput } from './jm-store-tour-types.js'

import type {
  JmApplyLibraryTaskInput,
  JmCompleteLibraryAssetInput,
  JmCompleteLibraryAssetResult,
  JmCreateLibraryStoreInput,
  JmCreateUploadStoreInput,
} from './jm-store-library-input-types.js'
export type {
  JmApplyLibraryMediaInput,
  JmApplyLibraryTaskInput,
  JmCompleteLibraryAssetInput,
  JmCreateLibraryStoreInput,
  JmCreateUploadStoreInput,
} from './jm-store-library-input-types.js'

type TaskBudgetFields = { feeCurrency?: 'CNY' | null; budget: number; creditBudget?: number }
export type JmCreationProof = { createdByUserId: string; createRequestDigest: string }
export type JmCreatedTask = JmTaskRecord & { replayed?: true; createDefaultLibraryId?: string | null }
export type JmCreateTaskStoreInput = TaskBudgetFields & {
  createRequestDigest?: string
  id: string
  scope: JmProjectScope
  name: string
  kind: JmPurpose
  script: string
  scene: string
  speed: number
  spent: number
  segments: readonly JmSegment[]
  durationSource: JmDurationSource
  expectedSeconds: number | null
  timing: JmTiming | null
  paceProfile: JmPaceProfile | null
  paceAnalysis: JmPaceAnalysis | null
  tourSettings: TourSettings | null
  tour?: JmTourInitialStateStoreInput
  shootingMode: JmShootingMode
  wardrobe: string
  tailFrameState: JmTailFrameState | null
  generationState?: JmGenerationState | null
  promptHistory: JmPromptHistoryEntry[]
  budgetRequests: JmBudgetRequestRecord[]
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: JmJsonObject
  createdByUserId: string
  now: Date
}

export type JmUpdateTaskStoreInput = TaskBudgetFields & {
  taskId: string
  expectedVersion: number
  scope: JmProjectScope
  name: string
  script: string
  scene: string
  speed: number
  segments?: readonly JmSegment[]
  durationSource?: JmDurationSource
  expectedSeconds?: number | null
  timing?: JmTiming | null
  paceProfile?: JmPaceProfile | null
  paceAnalysis?: JmPaceAnalysis | null
  tourSettings?: TourSettings | null
  tour?: JmTourUpdateStoreInput
  shootingMode?: JmShootingMode
  wardrobe?: string
  tailFrameState?: JmTailFrameState | null
  promptHistory?: JmPromptHistoryEntry[]
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: JmJsonObject
  now: Date
}

export type JmCreateBenchmarkUploadStoreInput = {
  id: string
  taskId: string
  scope: JmProjectScope
  fileName: string
  contentType: string
  byteSize: number
  createdByUserId: string
  now: Date
}

export type JmCompleteBenchmarkStoreInput = {
  durationSeconds: number | null
  uploadId: string
  taskId: string
  scope: JmProjectScope
  sha256: string
  platformVersionId: string
  releaseOutboxId: string
  now: Date
}

export type JmBeginTranscriptionStoreInput = {
  id: string
  taskId: string
  scope: JmProjectScope
  profileKey: string
  requestDigest?: string
  profileDigest?: string
  modelParameters: JmJsonObject
  transcribeModel: JmTranscribeModel
  keywords: string
  progress: JmTranscriptionProgressRecord
  createdByUserId: string
  now: Date
}

export type JmUpdateTranscriptionStoreInput = {
  taskId: string
  scope: JmProjectScope
  now: Date
  expectedStatus: JmTranscriptionRecord['status']
  expectedPlatformTranscriptionId: string | null
  expectedUpdatedAt: string
  status?: JmTranscriptionRecord['status']
  platformTranscriptionId?: string | null
  progress?: JmTranscriptionProgressRecord | null
  error?: JmTranscriptionErrorRecord | null
  completedAt?: string | null
}

export type JmCompleteTranscriptionStoreInput = {
  taskId: string
  scope: JmProjectScope
  platformTranscriptionId: string
  originalText: string
  rawText: string
  beforePunctuation: string
  segments: readonly JmTranscriptionSegmentRecord[]
  punctuationChanges: readonly JmPunctuationChangeRecord[]
  timelineSummary: JmTranscriptionTimelineSummaryRecord
  timeline: JmJsonObject
  reviewCount: number
  note: string
  backupHex: string
  progress: JmTranscriptionProgressRecord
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

export type JmStore = JmRecycleStore &
  JmRoundStore & {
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
    reserveTaskMediaRelease(
      taskId: string,
      entry: JmHoldOutboxRecord,
    ): Promise<{ release: boolean; owner: string; token: string } | null>
    pendingOutbox(scope: JmScope): Promise<JmHoldOutboxRecord[]>
    claimableOutbox(now: Date, limit: number): Promise<JmHoldOutboxRecord[]>
    claimOutboxLease(
      id: string,
      owner: string,
      now: Date,
      expiresAt: Date,
    ): Promise<JmHoldOutboxRecord | null>
    renewOutboxLease(
      id: string,
      owner: string,
      now: Date,
      expiresAt: Date,
      token?: string | null,
    ): Promise<boolean>
    releaseOutboxLease(id: string, owner: string, now: Date, token?: string | null): Promise<void>
    markOutboxDone(
      id: string,
      now: Date,
      options?: { readonly fence?: { readonly owner: string; readonly token: string | null } },
    ): Promise<boolean>
    markOutboxAttempt(
      id: string,
      now: Date,
      options?: {
        readonly errorCode?: string
        readonly fence?: { readonly owner: string; readonly token: string | null }
      },
    ): Promise<boolean>
    requeueOutbox(id: string, now?: Date): Promise<boolean>
    createTask(input: JmCreateTaskStoreInput): Promise<JmCreatedTask>
    taskById(taskId: string, scope: JmProjectScope, proof?: JmCreationProof): Promise<JmCreatedTask | null>
    clearCreateDefault(taskId: string, scope: JmProjectScope, libraryId: string): Promise<void>
    tasksFor(scope: JmProjectScope): Promise<JmTaskRecord[]>
    tasksWithGenerationState(): Promise<JmTaskRecord[]>
    taskMediaFor(taskId: string, scope: JmProjectScope): Promise<JmTaskMediaRecord[]>
    taskMediaForProject(scope: JmProjectScope): Promise<JmTaskMediaRecord[]>
    updateTask(input: JmUpdateTaskStoreInput): Promise<JmTaskRecord>
    updateTailFrameState(input: JmUpdateTailFrameStoreInput): Promise<JmTaskRecord>
    withTaskBudgetLock<T>(
      taskId: string,
      scope: JmProjectScope,
      fn: (tx: JmTaskBudgetTx) => Promise<T>,
    ): Promise<T>
    bumpTaskVersion(taskId: string, scope: JmProjectScope, now: Date): Promise<boolean>
    withTaskGenerationLock<T>(
      taskId: string,
      scope: JmProjectScope,
      fn: (tx: JmTaskGenerationTx) => Promise<T>,
    ): Promise<T>
    applyPaceCalibration(
      input: JmCalibrateTaskStoreInput,
    ): Promise<{ task: JmTaskRecord; measurement: JmPaceMeasurementRecord }>
    createPaceMeasurement(input: JmCreatePaceMeasurementStoreInput): Promise<JmPaceMeasurementRecord>
    paceMeasurementsFor(taskId: string, scope: JmProjectScope): Promise<JmPaceMeasurementRecord[]>
    applyLibraryToTask(
      input: JmApplyLibraryTaskInput,
    ): Promise<{ task: JmTaskRecord; media: JmTaskMediaRecord[] }>
    benchmarkUploadById(
      uploadId: string,
      taskId: string,
      scope: JmProjectScope,
    ): Promise<JmTaskBenchmarkRecord | null>
    createBenchmarkUpload(input: JmCreateBenchmarkUploadStoreInput): Promise<JmTaskBenchmarkRecord>
    latestBenchmark(taskId: string, scope: JmProjectScope): Promise<JmTaskBenchmarkRecord | null>
    completeBenchmark(input: JmCompleteBenchmarkStoreInput): Promise<JmTaskBenchmarkRecord>
    transcriptionForTask(taskId: string, scope: JmProjectScope): Promise<JmTranscriptionRecord | null>
    beginTranscription(input: JmBeginTranscriptionStoreInput): Promise<JmTranscriptionRecord>
    updateTranscription(input: JmUpdateTranscriptionStoreInput): Promise<JmTranscriptionRecord>
    completeTranscription(
      input: JmCompleteTranscriptionStoreInput,
    ): Promise<{ task: JmTaskRecord; transcription: JmTranscriptionRecord }>
    segmentUploadById(
      id: string,
      taskId: string,
      scope: JmProjectScope,
    ): Promise<JmSegmentUploadRecord | null>
    createSegmentUpload(input: JmCreateSegmentUploadStoreInput): Promise<JmSegmentUploadRecord>
    completeSegmentUpload(input: JmCompleteSegmentUploadStoreInput): Promise<{
      task: JmTaskRecord
      version: JmSegmentVersionRecord
      upload: JmSegmentUploadRecord
    }>
    segmentVersionsForTask(taskId: string, scope: JmProjectScope): Promise<JmSegmentVersionRecord[]>
    segmentReviewsForTask(taskId: string, scope: JmProjectScope): Promise<JmSegmentReviewRecord[]>
    segmentConfirmationsForTask(taskId: string, scope: JmProjectScope): Promise<JmSegmentConfirmationRecord[]>
    beginSegmentReview(input: JmBeginSegmentReviewStoreInput): Promise<JmSegmentReviewRecord>
    completeSegmentReview(input: JmCompleteSegmentReviewStoreInput): Promise<{
      task: JmTaskRecord
      review: JmSegmentReviewRecord
    }>
    confirmSegment(input: JmConfirmSegmentStoreInput): Promise<{
      task: JmTaskRecord
      confirmation: JmSegmentConfirmationRecord
    }>
    restoreSegmentVersion(input: JmRestoreSegmentVersionStoreInput): Promise<{
      task: JmTaskRecord
      version: JmSegmentVersionRecord
    }>
    tourRouteVersionsFor(taskId: string, scope: JmProjectScope): Promise<JmTourRouteVersionRecord[]>
    tourOperationsFor(taskId: string, scope: JmProjectScope): Promise<JmTourOperationRecord[]>
    finalCompositionsForTask(taskId: string, scope: JmProjectScope): Promise<JmFinalCompositionRecord[]>
    createFinalComposition(input: JmCreateFinalCompositionStoreInput): Promise<JmFinalCompositionRecord>
    taskReferences(taskId: string, scope: JmProjectScope): Promise<JmTaskReferenceRecord[]>
    taskByIdInWorkspace(taskId: string, scope: JmScope): Promise<JmTaskRecord | null>
    referenceUploadById(
      uploadId: string,
      taskId: string,
      scope: JmProjectScope,
    ): Promise<JmReferenceUploadRecord | null>
    createReferenceUpload(input: JmCreateReferenceUploadStoreInput): Promise<JmReferenceUploadRecord>
    registeredReferenceUploadByVersion(
      versionId: string,
      scope: JmProjectScope,
      userId: string,
    ): Promise<JmReferenceUploadRecord | null>
    taskReferenceByVersion(
      versionId: string,
      scope: JmProjectScope,
      userId: string,
    ): Promise<JmTaskReferenceRecord | null>
    latestWardrobeExtraction(
      taskId: string,
      scope: JmProjectScope,
    ): Promise<JmWardrobeExtractionRecord | null>
    latestWardrobeExtractionForSource(
      taskId: string,
      scope: JmProjectScope,
      sourceSha256: string,
    ): Promise<JmWardrobeExtractionRecord | null>
    wardrobeExtractionByCacheKey(cacheKey: string): Promise<JmWardrobeExtractionRecord | null>
    wardrobeExtractionById(id: string): Promise<JmWardrobeExtractionRecord | null>
    applyReferenceBinding(
      input: JmApplyReferenceBindingInput,
    ): Promise<{ task: JmTaskRecord; reference: JmTaskReferenceRecord }>
    removeReference(
      input: JmRemoveReferenceStoreInput,
    ): Promise<{ task: JmTaskRecord; reference: JmTaskReferenceRecord }>
    applyWardrobeExtraction(
      input: JmApplyWardrobeExtractionInput,
    ): Promise<{ task: JmTaskRecord; extraction: JmWardrobeExtractionRecord | null }>
    appearanceCopiesForTask(taskId: string, scope: JmProjectScope): Promise<JmAppearanceCopyRecord[]>
    createAppearanceCopy(
      input: JmCreateAppearanceCopyStoreInput,
    ): Promise<{ task: JmTaskRecord; copy: JmAppearanceCopyRecord }>
    disconnect(): Promise<void>
  }
