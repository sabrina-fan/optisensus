import type { JmMediaRole, JmShootingMode, JmWorkbench } from './types.js'
import type { CropRegion, JmReferenceRole, JmReferenceStatus, TrimRange } from './reference-policy.js'

export type JmReferenceSourceRecord = {
  kind: 'upload' | 'attach'
  platformVersionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  width: number | null
  height: number | null
}

export type JmReferenceProcessedRecord = {
  kind: 'video' | 'image'
  platformVersionId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  width: number | null
  height: number | null
  holderId: string
  audio: boolean | null
  version: string
  crop: CropRegion | null
  trim: TrimRange | null
}

export type JmReferenceHistoryEntry = {
  event: 'bound' | 'replaced' | 'removed' | 'copied_from'
  revision: number
  platformVersionId: string
  at: string
  previousRevision?: number
  staleSegmentIndexes?: number[]
  sourceTaskId?: string
  sourceRevision?: number
}

export type JmTaskReferenceRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  role: JmReferenceRole
  revision: number
  status: JmReferenceStatus
  source: JmReferenceSourceRecord
  processed: JmReferenceProcessedRecord
  history: JmReferenceHistoryEntry[]
  createdByUserId: string
  updatedByUserId: string
  createdAt: string
  updatedAt: string
}

export type JmReferenceUploadRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  role: JmReferenceRole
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

export type JmWardrobeExtractionRecord = {
  id: string
  cacheKey: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  userId: string
  sourceVersionId: string
  sourceSha256: string
  cropVersion: string
  cropRegion: CropRegion
  platformVersionId: string
  holderId: string
  imageSha256: string
  byteSize: number
  width: number
  height: number
  quality: Record<string, unknown>
  executionId: string
  extractedAt: string
  createdAt: string
  updatedAt: string
}

export type JmAppearanceBudgetView = {
  source_budget: number
  source_spent: number
  target_budget: number
  target_spent: number
  relation: 'copied_without_charge'
}

export type JmAppearanceCopyRecord = {
  id: string
  sourceTaskId: string
  targetTaskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  createdByUserId: string
  sourceReferences: JmReferenceViewRecord[]
  targetReferences: JmReferenceViewRecord[]
  promptHistory: Record<string, unknown>[]
  budget: JmAppearanceBudgetView
  segmentMap: {
    source_index: number
    target_index: number
    outfit_changed: boolean
  }[]
  createdAt: string
  updatedAt: string
}

export type JmReferenceViewRecord = {
  role: JmReferenceRole
  revision: number
  status: JmReferenceStatus
  source: JmReferenceSourceRecord
  processed: Omit<JmReferenceProcessedRecord, 'holderId'>
  history: JmReferenceHistoryEntry[]
}

export type JmReferenceUploadView = {
  uploadId: string
  status: JmReferenceUploadRecord['status']
  fileName: string
  contentType: string
  byteSize: number
  role: JmReferenceRole
}

export type JmReferenceScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
}

type JmReferenceProcessedView = Omit<JmReferenceProcessedRecord, 'holderId'>

export type JmReferenceView = {
  role: JmReferenceRole
  revision: number
  status: JmReferenceStatus
  source: JmReferenceSourceRecord
  processed: JmReferenceProcessedView
  history: JmReferenceHistoryEntry[]
}

export type JmCreateReferenceUploadStoreInput = {
  id: string
  taskId: string
  scope: JmReferenceScope
  role: JmReferenceRole
  fileName: string
  contentType: string
  byteSize: number
  createdByUserId: string
  now: Date
}

export type JmApplyReferenceBindingInput = {
  taskId: string
  scope: JmReferenceScope
  expectedVersion: number
  role: JmReferenceRole
  referenceId: string
  revision: number
  source: JmReferenceSourceRecord
  processed: JmReferenceProcessedRecord
  history: JmReferenceHistoryEntry[]
  segments: readonly Record<string, unknown>[]
  uploadId: string | null
  uploadSourceVersionId: string | null
  uploadSha256: string | null
  release: { id: string; platformVersionId: string; holderId: string } | null
  actorUserId: string
  now: Date
}

export type JmRemoveReferenceStoreInput = {
  taskId: string
  scope: JmReferenceScope
  expectedVersion: number
  role: JmReferenceRole
  history: JmReferenceHistoryEntry[]
  segments: readonly Record<string, unknown>[]
  actorUserId: string
  now: Date
}

export type JmApplyWardrobeExtractionInput = {
  taskId: string
  scope: JmReferenceScope
  expectedVersion: number
  segments: readonly Record<string, unknown>[] | null
  create: JmWardrobeExtractionRecord | null
  actorUserId: string
  now: Date
}

export type JmCreateAppearanceCopyMediaSeed = {
  id: string
  role: JmMediaRole
  platformVersionId: string
  holderId: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  sourceLibraryId: string
  sourceLibraryName: string
  sourceLibraryRevision: number
}

export type JmCreateAppearanceCopyReferenceSeed = {
  id: string
  role: JmReferenceRole
  revision: number
  source: JmReferenceSourceRecord
  processed: JmReferenceProcessedRecord
  history: JmReferenceHistoryEntry[]
}

export type JmCreateAppearanceCopyStoreInput = {
  task: {
    id: string
    scope: JmReferenceScope
    name: string
    kind: 'narration' | 'tour'
    script: string
    scene: string
    speed: number
    budget: number
    feeCurrency?: 'CNY' | null
    creditBudget: number | null
    spent: number
    segments: readonly Record<string, unknown>[]
    durationSource: string
    expectedSeconds: number | null
    timing: Record<string, unknown> | null
    paceProfile: Record<string, unknown> | null
    paceAnalysis: Record<string, unknown> | null
    tourSettings: Record<string, unknown> | null
    tour: {
      routeVersionId: string
      operationId: string
      snapshot: Record<string, unknown>
      snapshotDigest: string
      updatedSegments: number[]
      unchangedSegments: number[]
      summary: Record<string, unknown>
      createdByUserId: string
    } | null
    shootingMode: JmShootingMode
    wardrobe: string
    libraryId: string | null
    libraryName: string | null
    materialRevision: string | null
    roundNumber?: number
    roundKey?: string
    tailFrameState: null
    promptHistory: Record<string, unknown>[]
    budgetRequests: unknown[]
    modelProfileKey: string | null
    modelConfigVersion: number | null
    modelParameters: Record<string, unknown>
    createdByUserId: string
    now: Date
  }
  references: readonly JmCreateAppearanceCopyReferenceSeed[]
  media: readonly JmCreateAppearanceCopyMediaSeed[]
  copy: {
    id: string
    sourceTaskId: string
    targetTaskId: string
    sourceReferences: JmReferenceView[]
    targetReferences: JmReferenceView[]
    promptHistory: Record<string, unknown>[]
    budget: JmAppearanceBudgetView
    segmentMap: JmAppearanceCopyRecord['segmentMap']
    createdByUserId: string
    now: Date
  }
}
