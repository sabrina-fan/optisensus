import { rowDate, rowNumber, rowOptionalDate, rowOptionalText, rowText } from './asset-records.js'
import type { ProbeResultV3 } from './mp-003-contract.js'

export type Row = Record<string, unknown>

export type RemakeScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly workbench: 'ic'
}

export type RemakeReferenceRecord = {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly projectId: string
  readonly assetId: string
  readonly sourceVersionId: string
  readonly sourceObjectVersion: string
  readonly sha256: string
  readonly byteSize: number
  readonly contentType: string
  readonly fileName: string
  readonly probe: ProbeResultV3
  readonly createdByUserId: string
  readonly createdAt: string
}

export type RemakeFrameError = {
  readonly code: string
  readonly message: string
  readonly reason?: string
}

export type RemakeFrameStatus = 'pending' | 'ready' | 'rejected'

export type RemakeFrameRecord = {
  readonly id: string
  readonly referenceId: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly projectId: string
  readonly requestKey: string
  readonly requestedTime: string
  readonly selectionJson: unknown
  readonly requestJson: unknown
  readonly status: RemakeFrameStatus
  readonly taskId: string
  readonly intentKey: string
  readonly taskStatus: string
  readonly executionId: string | null
  readonly usageId: string | null
  readonly resultJson: unknown
  readonly errorJson: RemakeFrameError | null
  readonly createdByUserId: string
  readonly verifiedAt: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export type RemakeFramePatch = {
  readonly status: RemakeFrameStatus
  readonly taskStatus: string
  readonly executionId: string | null
  readonly usageId: string | null
  readonly resultJson: unknown
  readonly errorJson: RemakeFrameError | null
  readonly verifiedAt: string | null
}

export function scopeWhere(scope: RemakeScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function statusOf(value: string): RemakeFrameStatus {
  return value === 'ready' || value === 'rejected' ? value : 'pending'
}

function errorOf(value: unknown): RemakeFrameError | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Row
  if (typeof record.code !== 'string' || typeof record.message !== 'string') return null
  return {
    code: record.code,
    message: record.message,
    ...(typeof record.reason === 'string' ? { reason: record.reason } : {}),
  }
}

export function toReferenceRecord(row: Row): RemakeReferenceRecord {
  return {
    id: rowText(row, 'id'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    workbench: 'ic',
    projectId: rowText(row, 'projectId'),
    assetId: rowText(row, 'assetId'),
    sourceVersionId: rowText(row, 'sourceVersionId'),
    sourceObjectVersion: rowText(row, 'sourceObjectVersion'),
    sha256: rowText(row, 'sha256'),
    byteSize: rowNumber(row, 'byteSize'),
    contentType: rowText(row, 'contentType'),
    fileName: rowText(row, 'fileName'),
    probe: row.probeJson as ProbeResultV3,
    createdByUserId: rowText(row, 'createdByUserId'),
    createdAt: rowDate(row, 'createdAt'),
  }
}

export function toFrameRecord(row: Row): RemakeFrameRecord {
  return {
    id: rowText(row, 'id'),
    referenceId: rowText(row, 'referenceId'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    workbench: 'ic',
    projectId: rowText(row, 'projectId'),
    requestKey: rowText(row, 'requestKey'),
    requestedTime: rowText(row, 'requestedTime'),
    selectionJson: row.selectionJson,
    requestJson: row.requestJson,
    status: statusOf(rowText(row, 'status')),
    taskId: rowText(row, 'taskId'),
    intentKey: rowText(row, 'intentKey'),
    taskStatus: rowText(row, 'taskStatus'),
    executionId: rowOptionalText(row, 'executionId'),
    usageId: rowOptionalText(row, 'usageId'),
    resultJson: row.resultJson,
    errorJson: errorOf(row.errorJson),
    createdByUserId: rowText(row, 'createdByUserId'),
    verifiedAt: rowOptionalDate(row, 'verifiedAt'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
  }
}

export function referenceData(record: RemakeReferenceRecord): Row {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: record.workbench,
    projectId: record.projectId,
    assetId: record.assetId,
    sourceVersionId: record.sourceVersionId,
    sourceObjectVersion: record.sourceObjectVersion,
    sha256: record.sha256,
    byteSize: BigInt(record.byteSize),
    contentType: record.contentType,
    fileName: record.fileName,
    probeJson: record.probe,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

export function frameData(record: RemakeFrameRecord, dbNull: object): Row {
  return {
    id: record.id,
    referenceId: record.referenceId,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: record.workbench,
    projectId: record.projectId,
    requestKey: record.requestKey,
    requestedTime: record.requestedTime,
    selectionJson: record.selectionJson,
    requestJson: record.requestJson,
    status: record.status,
    taskId: record.taskId,
    intentKey: record.intentKey,
    taskStatus: record.taskStatus,
    executionId: record.executionId,
    usageId: record.usageId,
    resultJson: record.resultJson === null ? dbNull : record.resultJson,
    errorJson: record.errorJson === null ? dbNull : record.errorJson,
    createdByUserId: record.createdByUserId,
    verifiedAt: record.verifiedAt === null ? null : new Date(record.verifiedAt),
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}
