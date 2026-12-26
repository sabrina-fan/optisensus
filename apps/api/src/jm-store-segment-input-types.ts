import type { JmJsonObject } from './jm/types.js'
import type { JmSegmentReviewStatus } from './jm/segment-types.js'
import type { JmProjectScope } from './jm-store-scope-types.js'

export type JmCreateSegmentUploadStoreInput = {
  id: string
  taskId: string
  scope: JmProjectScope
  segmentIndex: number
  fileName: string
  contentType: string
  byteSize: number
  createdByUserId: string
  now: Date
}

export type JmCompleteSegmentUploadStoreInput = {
  uploadId: string
  versionId: string
  taskId: string
  scope: JmProjectScope
  segmentIndex: number
  platformVersionId: string
  holderId: string
  sha256: string
  now: Date
}

export type JmBeginSegmentReviewStoreInput = {
  id: string
  taskId: string
  scope: JmProjectScope
  segmentIndex: number
  versionId: string
  profileKey: string
  modelParameters: JmJsonObject
  analysisProfileKey: string
  analysisParameters: JmJsonObject
  reviewTrigger: 'manual' | 'initial'
  createdByUserId: string
  now: Date
}

export type JmCompleteSegmentReviewStoreInput = {
  id: string
  taskId: string
  scope: JmProjectScope
  status: Exclude<JmSegmentReviewStatus, 'reviewing'>
  check: JmJsonObject
  platformTranscriptionId: string | null
  platformAnalysisId: string | null
  now: Date
}

export type JmConfirmSegmentStoreInput = {
  id: string
  taskId: string
  scope: JmProjectScope
  segmentIndex: number
  versionId: string
  confirmedByUserId: string
  confirmedAt: Date
  now: Date
}

export type JmRestoreSegmentVersionStoreInput = {
  observedPrompt: string | undefined
  taskId: string
  scope: JmProjectScope
  segmentIndex: number
  versionId: string
  now: Date
}
