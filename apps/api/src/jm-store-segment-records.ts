import { JmStoreConflictError } from './jm/errors.js'
import { storedModelParameters } from './jm/task-policy.js'
import { objectCheck } from './jm/segment-state.js'
import type { JmProjectScope } from './jm-store-types.js'
import type { JmJsonObject } from './jm/types.js'
import type {
  JmSegmentConfirmationRecord,
  JmSegmentReviewRecord,
  JmSegmentReviewStatus,
  JmSegmentUploadRecord,
  JmSegmentVersionRecord,
} from './jm/segment-types.js'

export type Row = Record<string, unknown>

export function scopeFields(scope: JmProjectScope): JmProjectScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

export function requiredRow(row: Row | null): Row {
  if (!row) throw new JmStoreConflictError('state_conflict')
  return row
}

export function text(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  throw new Error(`JM 片段字段 ${key} 损坏`)
}

function optionalText(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error(`JM 片段字段 ${key} 损坏`)
}

export function numberValue(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') return Number(value)
  throw new Error(`JM 片段数字 ${key} 损坏`)
}

function boolValue(row: Row, key: string): boolean {
  const value = row[key]
  if (typeof value === 'boolean') return value
  throw new Error(`JM 片段布尔值 ${key} 损坏`)
}

export function dateValue(value: unknown, key: string): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error(`JM 片段时间 ${key} 损坏`)
}

function rowDate(row: Row, key: string): string {
  return dateValue(row[key], key)
}

function optionalDate(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  return dateValue(value, key)
}

function storedParameters(value: unknown): JmJsonObject {
  try {
    return storedModelParameters(value)
  } catch {
    throw new Error('JM 片段模型参数损坏')
  }
}

export function toJmSegmentUploadRecord(row: Row): JmSegmentUploadRecord {
  const status = row.status
  if (status !== 'pending' && status !== 'registered') throw new Error('JM 片段上传状态损坏')
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: 'jm',
    projectId: text(row, 'projectId'),
    segmentIndex: numberValue(row, 'segmentIndex'),
    fileName: text(row, 'fileName'),
    contentType: text(row, 'contentType'),
    byteSize: numberValue(row, 'byteSize'),
    status,
    versionId: optionalText(row, 'versionId'),
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
  }
}

export function toJmSegmentVersionRecord(row: Row): JmSegmentVersionRecord {
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: 'jm',
    projectId: text(row, 'projectId'),
    segmentIndex: numberValue(row, 'segmentIndex'),
    versionNumber: numberValue(row, 'versionNumber'),
    fileName: text(row, 'fileName'),
    contentType: text(row, 'contentType'),
    byteSize: numberValue(row, 'byteSize'),
    sha256: text(row, 'sha256'),
    platformVersionId: text(row, 'platformVersionId'),
    holderId: text(row, 'holderId'),
    uploadId: text(row, 'uploadId'),
    isActive: boolValue(row, 'isActive'),
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
  }
}

function reviewStatus(value: unknown): JmSegmentReviewStatus {
  if (value === 'reviewing' || value === 'passed' || value === 'review') return value
  throw new Error('JM 片段复核状态损坏')
}

function reviewTrigger(value: unknown): 'manual' | 'initial' {
  if (value === 'manual' || value === 'initial') return value
  throw new Error('JM 片段复核触发方式损坏')
}

export function toJmSegmentReviewRecord(row: Row): JmSegmentReviewRecord {
  const rawCheck = row.checkJson
  const check = rawCheck === null || rawCheck === undefined ? null : objectCheck(rawCheck)
  if (rawCheck !== null && rawCheck !== undefined && check === null) {
    throw new Error('JM 片段复核结果损坏')
  }
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: 'jm',
    projectId: text(row, 'projectId'),
    segmentIndex: numberValue(row, 'segmentIndex'),
    versionId: text(row, 'versionId'),
    status: reviewStatus(row.status),
    reviewTrigger: reviewTrigger(row.reviewTrigger),
    profileKey: text(row, 'profileKey'),
    modelParameters: storedParameters(row.modelParameters),
    analysisProfileKey: text(row, 'analysisProfileKey'),
    analysisParameters: storedParameters(row.analysisParameters),
    platformTranscriptionId: optionalText(row, 'platformTranscriptionId'),
    platformAnalysisId: optionalText(row, 'platformAnalysisId'),
    check,
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
    completedAt: optionalDate(row, 'completedAt'),
  }
}

export function toJmSegmentConfirmationRecord(row: Row): JmSegmentConfirmationRecord {
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: 'jm',
    projectId: text(row, 'projectId'),
    segmentIndex: numberValue(row, 'segmentIndex'),
    versionId: text(row, 'versionId'),
    confirmedByUserId: text(row, 'confirmedByUserId'),
    confirmedAt: rowDate(row, 'confirmedAt'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
  }
}
