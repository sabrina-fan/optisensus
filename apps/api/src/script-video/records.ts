import type {
  ScriptRenderStatus,
  ScriptSnapshot,
  ScriptTaskKind,
  ScriptTaskStatus,
  ScriptVideoCopyRecord,
  ScriptVideoOwnerScope,
  ScriptVideoRenderRecord,
  ScriptVideoTaskRecord,
  ScriptVideoVersionRecord,
  TaskResult,
} from './types.ts'

type Row = Record<string, unknown>

function objectValue(value: unknown, field: string): Row {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Row
  throw new Error(`脚本视频记录缺少 ${field}`)
}

function textValue(row: Row, field: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`脚本视频记录缺少 ${field}`)
  return value
}

function optionalText(row: Row, field: string): string | null {
  const value = row[field]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`脚本视频记录字段无效 ${field}`)
  return value
}

function isoValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error('脚本视频记录缺少时间')
}

function intValue(value: unknown, field: string): number {
  const parsed = typeof value === 'bigint' ? Number(value) : typeof value === 'number' ? value : Number(value)
  if (!Number.isSafeInteger(parsed)) throw new Error(`脚本视频记录字段无效 ${field}`)
  return parsed
}

function optionalInt(row: Row, field: string): number | null {
  if (row[field] === null || row[field] === undefined) return null
  return intValue(row[field], field)
}

function scopeOf(row: Row): ScriptVideoOwnerScope {
  if (row.workbench !== 'ic') throw new Error('脚本视频工作台无效')
  return {
    workspaceId: textValue(row, 'workspaceId'),
    ownerNamespace: textValue(row, 'ownerNamespace'),
    workbench: 'ic',
    projectId: textValue(row, 'projectId'),
    ownerUserId: textValue(row, 'ownerUserId'),
  }
}

function scopeColumns(scope: ScriptVideoOwnerScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
    ownerUserId: scope.ownerUserId,
  }
}

function auditFields(row: Row) {
  return {
    errorCode: optionalText(row, 'errorCode'),
    errorMessage: optionalText(row, 'errorMessage'),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
    updatedAt: isoValue(row.updatedAt),
  }
}

export function copyRecord(row: Row): ScriptVideoCopyRecord {
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    requestKey: textValue(row, 'requestKey'),
    requestHash: textValue(row, 'requestHash'),
    sourceExampleId: optionalText(row, 'sourceExampleId'),
    name: textValue(row, 'name'),
    latestVersion: intValue(row.latestVersion, 'latestVersion'),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
    updatedAt: isoValue(row.updatedAt),
  }
}

export function copyRow(record: ScriptVideoCopyRecord): Row {
  return {
    id: record.id,
    ...scopeColumns(record.scope),
    requestKey: record.requestKey,
    requestHash: record.requestHash,
    sourceExampleId: record.sourceExampleId,
    name: record.name,
    latestVersion: record.latestVersion,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

export function versionRecord(row: Row): ScriptVideoVersionRecord {
  const snapshot = objectValue(row.snapshotJson, 'snapshotJson') as unknown as ScriptSnapshot
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    copyId: textValue(row, 'copyId'),
    version: intValue(row.version, 'version'),
    name: textValue(row, 'name'),
    sourceExampleId: optionalText(row, 'sourceExampleId'),
    snapshot,
    snapshotDigest: textValue(row, 'snapshotDigest'),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
  }
}

export function versionRow(record: ScriptVideoVersionRecord): Row {
  return {
    id: record.id,
    ...scopeColumns(record.scope),
    copyId: record.copyId,
    version: record.version,
    name: record.name,
    sourceExampleId: record.sourceExampleId,
    snapshotJson: record.snapshot,
    snapshotDigest: record.snapshotDigest,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

function taskKind(value: unknown): ScriptTaskKind {
  if (value === 'storyboard' || value === 'video') return value
  throw new Error('脚本视频任务类型无效')
}

function taskStatus(value: unknown): ScriptTaskStatus {
  if (value === 'pending' || value === 'succeeded' || value === 'failed') return value
  throw new Error('脚本视频任务状态无效')
}

export function taskRecord(row: Row): ScriptVideoTaskRecord {
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    copyId: textValue(row, 'copyId'),
    version: intValue(row.version, 'version'),
    kind: taskKind(row.kind),
    itemKey: textValue(row, 'itemKey'),
    status: taskStatus(row.status),
    attempt: intValue(row.attempt, 'attempt'),
    profileKey: textValue(row, 'profileKey'),
    requestKey: textValue(row, 'requestKey'),
    invocationId: optionalText(row, 'invocationId'),
    result: objectValue(row.resultJson, 'resultJson') as TaskResult,
    ...auditFields(row),
  }
}

export function taskRow(record: ScriptVideoTaskRecord): Row {
  return {
    id: record.id,
    ...scopeColumns(record.scope),
    copyId: record.copyId,
    version: record.version,
    kind: record.kind,
    itemKey: record.itemKey,
    status: record.status,
    attempt: record.attempt,
    profileKey: record.profileKey,
    requestKey: record.requestKey,
    invocationId: record.invocationId,
    resultJson: record.result,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

function renderStatus(value: unknown): ScriptRenderStatus {
  if (value === 'pending' || value === 'succeeded' || value === 'failed') return value
  throw new Error('脚本视频渲染状态无效')
}

export function renderRecord(row: Row): ScriptVideoRenderRecord {
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    copyId: textValue(row, 'copyId'),
    version: intValue(row.version, 'version'),
    requestKey: textValue(row, 'requestKey'),
    requestHash: textValue(row, 'requestHash'),
    status: renderStatus(row.status),
    attempt: intValue(row.attempt, 'attempt'),
    title: textValue(row, 'title'),
    recipeDigest: textValue(row, 'recipeDigest'),
    outputVersionId: optionalText(row, 'outputVersionId'),
    outputSha256: optionalText(row, 'outputSha256'),
    outputBytes: optionalInt(row, 'outputBytes'),
    fileName: optionalText(row, 'fileName'),
    manifest: objectValue(row.manifestJson, 'manifestJson'),
    archiveId: optionalText(row, 'archiveId'),
    ...auditFields(row),
  }
}

export function renderRow(record: ScriptVideoRenderRecord): Row {
  return {
    id: record.id,
    ...scopeColumns(record.scope),
    copyId: record.copyId,
    version: record.version,
    requestKey: record.requestKey,
    requestHash: record.requestHash,
    status: record.status,
    attempt: record.attempt,
    title: record.title,
    recipeDigest: record.recipeDigest,
    outputVersionId: record.outputVersionId,
    outputSha256: record.outputSha256,
    outputBytes: record.outputBytes === null ? null : BigInt(record.outputBytes),
    fileName: record.fileName,
    manifestJson: record.manifest,
    archiveId: record.archiveId,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}
