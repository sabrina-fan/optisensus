import type {
  PopostEngineId,
  PopostOwnerScope,
  PopostProjectRecord,
  PopostRenderKind,
  PopostRenderRecord,
  PopostRenderStatus,
  PopostSnapshot,
  PopostVersionRecord,
} from './types.ts'

type Row = Record<string, unknown>

function objectValue(value: unknown, field: string): Row {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Row
  throw new Error(`场景记录缺少 ${field}`)
}

function textValue(row: Row, field: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`场景记录缺少 ${field}`)
  return value
}

function optionalText(row: Row, field: string): string | null {
  const value = row[field]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`场景记录字段无效 ${field}`)
  return value
}

function isoValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error('场景记录缺少时间')
}

function intValue(value: unknown, field: string): number {
  const parsed = typeof value === 'bigint' ? Number(value) : typeof value === 'number' ? value : Number(value)
  if (!Number.isSafeInteger(parsed)) throw new Error(`场景记录字段无效 ${field}`)
  return parsed
}

function optionalInt(row: Row, field: string): number | null {
  if (row[field] === null || row[field] === undefined) return null
  return intValue(row[field], field)
}

function scopeOf(row: Row): PopostOwnerScope {
  if (row.workbench !== 'ic') throw new Error('场景记录工作台无效')
  return {
    workspaceId: textValue(row, 'workspaceId'),
    ownerNamespace: textValue(row, 'ownerNamespace'),
    workbench: 'ic',
    projectId: textValue(row, 'projectId'),
    ownerUserId: textValue(row, 'ownerUserId'),
  }
}

function scopeColumns(scope: PopostOwnerScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
    ownerUserId: scope.ownerUserId,
  }
}

export function projectRecord(row: Row): PopostProjectRecord {
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    requestKey: textValue(row, 'requestKey'),
    requestHash: textValue(row, 'requestHash'),
    name: textValue(row, 'name'),
    latestVersion: intValue(row.latestVersion, 'latestVersion'),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
    updatedAt: isoValue(row.updatedAt),
  }
}

export function projectRow(record: PopostProjectRecord): Row {
  return {
    id: record.id,
    ...scopeColumns(record.scope),
    requestKey: record.requestKey,
    requestHash: record.requestHash,
    name: record.name,
    latestVersion: record.latestVersion,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

export function versionRecord(row: Row): PopostVersionRecord {
  const snapshot = objectValue(row.snapshotJson, 'snapshotJson') as unknown as PopostSnapshot
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    popostId: textValue(row, 'popostId'),
    version: intValue(row.version, 'version'),
    name: textValue(row, 'name'),
    snapshot,
    snapshotDigest: textValue(row, 'snapshotDigest'),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
  }
}

export function versionRow(record: PopostVersionRecord): Row {
  return {
    id: record.id,
    ...scopeColumns(record.scope),
    popostId: record.popostId,
    version: record.version,
    name: record.name,
    snapshotJson: record.snapshot,
    snapshotDigest: record.snapshotDigest,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

function kindValue(value: unknown): PopostRenderKind {
  if (value === 'preview' || value === 'render') return value
  throw new Error('场景渲染类型无效')
}

function engineValue(value: unknown): PopostEngineId {
  if (value === 'self' || value === 'internal-popost') return value
  throw new Error('场景渲染引擎无效')
}

function statusValue(value: unknown): PopostRenderStatus {
  if (value === 'pending' || value === 'succeeded' || value === 'failed') return value
  throw new Error('场景渲染状态无效')
}

export function renderRecord(row: Row): PopostRenderRecord {
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    popostId: textValue(row, 'popostId'),
    version: intValue(row.version, 'version'),
    requestKey: textValue(row, 'requestKey'),
    requestHash: textValue(row, 'requestHash'),
    kind: kindValue(row.kind),
    engine: engineValue(row.engine),
    status: statusValue(row.status),
    attempt: intValue(row.attempt, 'attempt'),
    snapshotDigest: textValue(row, 'snapshotDigest'),
    planDigest: textValue(row, 'planDigest'),
    outputVersionId: optionalText(row, 'outputVersionId'),
    outputSha256: optionalText(row, 'outputSha256'),
    outputBytes: optionalInt(row, 'outputBytes'),
    fileName: optionalText(row, 'fileName'),
    contentType: optionalText(row, 'contentType'),
    manifest: objectValue(row.manifestJson, 'manifestJson'),
    errorCode: optionalText(row, 'errorCode'),
    errorMessage: optionalText(row, 'errorMessage'),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
    updatedAt: isoValue(row.updatedAt),
  }
}

export function renderRow(record: PopostRenderRecord): Row {
  return {
    id: record.id,
    ...scopeColumns(record.scope),
    popostId: record.popostId,
    version: record.version,
    requestKey: record.requestKey,
    requestHash: record.requestHash,
    kind: record.kind,
    engine: record.engine,
    status: record.status,
    attempt: record.attempt,
    snapshotDigest: record.snapshotDigest,
    planDigest: record.planDigest,
    outputVersionId: record.outputVersionId,
    outputSha256: record.outputSha256,
    outputBytes: record.outputBytes === null ? null : BigInt(record.outputBytes),
    fileName: record.fileName,
    contentType: record.contentType,
    manifestJson: record.manifest,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}
