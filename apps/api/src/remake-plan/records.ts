import type { PopostEngineId } from '../popost/types.ts'
import type {
  RemakeAnalysisSummary,
  RemakePlanAnalysisStatus,
  RemakePlanRecord,
  RemakePlanScope,
  RemakePlanSnapshot,
  RemakePlanVersionRecord,
  RemakeReviewReport,
  RemakeRunKind,
  RemakeRunRecord,
  RemakeRunStatus,
} from './types.ts'

type Row = Record<string, unknown>

function textValue(row: Row, field: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`复刻记录缺少 ${field}`)
  return value
}

function optionalText(row: Row, field: string): string | null {
  const value = row[field]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`复刻记录字段无效 ${field}`)
  return value
}

function isoValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error('复刻记录缺少时间')
}

function optionalIso(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return isoValue(value)
}

function intValue(value: unknown, field: string): number {
  const parsed = typeof value === 'bigint' ? Number(value) : Number(value)
  if (!Number.isSafeInteger(parsed)) throw new Error(`复刻记录字段无效 ${field}`)
  return parsed
}

function optionalInt(value: unknown, field: string): number | null {
  return value === null || value === undefined ? null : intValue(value, field)
}

function objectOrNull<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'object' && !Array.isArray(value)) return value as T
  return null
}

function scopeOf(row: Row): RemakePlanScope {
  if (row.workbench !== 'ic') throw new Error('复刻记录工作台无效')
  return {
    workspaceId: textValue(row, 'workspaceId'),
    ownerNamespace: textValue(row, 'ownerNamespace'),
    workbench: 'ic',
    projectId: textValue(row, 'projectId'),
  }
}

export function planScopeWhere(scope: RemakePlanScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

export function toPlanRecord(row: Row): RemakePlanRecord {
  const pending =
    row.analysisStatus === 'pending'
      ? objectOrNull<import('./types.ts').PendingAnalysis>(row.analysisJson)
      : null
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    referenceId: textValue(row, 'referenceId'),
    requestKey: textValue(row, 'requestKey'),
    requestHash: textValue(row, 'requestHash'),
    name: textValue(row, 'name'),
    latestVersion: intValue(row.latestVersion, 'latestVersion'),
    analysisStatus: textValue(row, 'analysisStatus') as RemakePlanAnalysisStatus,
    analysisGeneration: intValue(row.analysisGeneration, 'analysisGeneration'),
    activeAnalysisId: optionalText(row, 'activeAnalysisId'),
    ...(pending?.acceptance
      ? { acceptance: pending.acceptance, analysis: pending.previous }
      : { analysis: objectOrNull<RemakeAnalysisSummary>(row.analysisJson) }),
    analysisError: objectOrNull<{ code: string; message: string }>(row.analysisErrorJson),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
    updatedAt: isoValue(row.updatedAt),
  }
}

export function planRowData(record: RemakePlanRecord, dbNull: object): Row {
  return {
    id: record.id,
    ...planScopeWhere(record.scope),
    referenceId: record.referenceId,
    requestKey: record.requestKey,
    requestHash: record.requestHash,
    name: record.name,
    latestVersion: record.latestVersion,
    analysisStatus: record.analysisStatus,
    analysisGeneration: record.analysisGeneration,
    activeAnalysisId: record.activeAnalysisId,
    analysisJson: record.analysis === null ? dbNull : record.analysis,
    analysisErrorJson: record.analysisError === null ? dbNull : record.analysisError,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

export function toPlanVersionRecord(row: Row): RemakePlanVersionRecord {
  const snapshot = objectOrNull<RemakePlanSnapshot>(row.snapshotJson)
  if (snapshot === null) throw new Error('复刻版本缺少快照')
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    planId: textValue(row, 'planId'),
    version: intValue(row.version, 'version'),
    name: textValue(row, 'name'),
    snapshot,
    snapshotDigest: textValue(row, 'snapshotDigest'),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
  }
}

export function planVersionRowData(record: RemakePlanVersionRecord): Row {
  return {
    id: record.id,
    ...planScopeWhere(record.scope),
    planId: record.planId,
    version: record.version,
    name: record.name,
    snapshotJson: record.snapshot,
    snapshotDigest: record.snapshotDigest,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

export function toRunRecord(row: Row): RemakeRunRecord {
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    planId: textValue(row, 'planId'),
    version: intValue(row.version, 'version'),
    requestKey: textValue(row, 'requestKey'),
    requestHash: textValue(row, 'requestHash'),
    kind: textValue(row, 'kind') as RemakeRunKind,
    engine: textValue(row, 'engine') as PopostEngineId,
    status: textValue(row, 'status') as RemakeRunStatus,
    attempt: intValue(row.attempt, 'attempt'),
    cancelRequested: row.cancelRequested === true,
    snapshotDigest: textValue(row, 'snapshotDigest'),
    planDigest: textValue(row, 'planDigest'),
    outputVersionId: optionalText(row, 'outputVersionId'),
    outputSha256: optionalText(row, 'outputSha256'),
    outputBytes: optionalInt(row.outputBytes, 'outputBytes'),
    fileName: optionalText(row, 'fileName'),
    contentType: optionalText(row, 'contentType'),
    manifest: objectOrNull<Record<string, unknown>>(row.manifestJson) ?? {},
    review: objectOrNull<RemakeReviewReport>(row.reviewJson),
    errorCode: optionalText(row, 'errorCode'),
    errorMessage: optionalText(row, 'errorMessage'),
    startedAt: optionalIso(row.startedAt),
    completedAt: optionalIso(row.completedAt),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
    updatedAt: isoValue(row.updatedAt),
  }
}

export function runRowData(record: RemakeRunRecord, dbNull: object): Row {
  return {
    id: record.id,
    ...planScopeWhere(record.scope),
    planId: record.planId,
    version: record.version,
    requestKey: record.requestKey,
    requestHash: record.requestHash,
    kind: record.kind,
    engine: record.engine,
    status: record.status,
    attempt: record.attempt,
    cancelRequested: record.cancelRequested,
    snapshotDigest: record.snapshotDigest,
    planDigest: record.planDigest,
    outputVersionId: record.outputVersionId,
    outputSha256: record.outputSha256,
    outputBytes: record.outputBytes === null ? null : BigInt(record.outputBytes),
    fileName: record.fileName,
    contentType: record.contentType,
    manifestJson: record.manifest,
    reviewJson: record.review === null ? dbNull : record.review,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    startedAt: record.startedAt === null ? null : new Date(record.startedAt),
    completedAt: record.completedAt === null ? null : new Date(record.completedAt),
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}
