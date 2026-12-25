import type { JmJsonObject, JmWorkbench } from './types.js'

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
