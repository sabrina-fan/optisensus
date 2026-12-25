import type {
  ProjectHistoryAccessGrantRecord,
  ProjectHistoryReferenceRecord,
  ProjectHistoryReferenceState,
  ProjectHistoryScope,
} from './types.ts'

type Row = Record<string, unknown>

function textValue(row: Row, field: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`历史记录缺少 ${field}`)
  return value
}

function optionalText(row: Row, field: string): string | null {
  const value = row[field]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`历史记录缺少 ${field}`)
  return value
}

function integerValue(row: Row, field: string): number {
  const value = row[field]
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'bigint') {
    const converted = Number(value)
    if (Number.isSafeInteger(converted)) return converted
  }
  throw new Error(`历史记录缺少 ${field}`)
}

function floatValue(row: Row, field: string): number {
  const value = row[field]
  if (typeof value === 'number' && Number.isFinite(value)) return value
  throw new Error(`历史记录缺少 ${field}`)
}

function isoValue(value: unknown, field: string): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string' && value.length > 0) return new Date(value).toISOString()
  throw new Error(`历史记录缺少 ${field}`)
}

function optionalIso(row: Row, field: string): string | null {
  const value = row[field]
  if (value === null || value === undefined) return null
  return isoValue(value, field)
}

function scopeOf(row: Row): ProjectHistoryScope {
  if (row.workbench !== 'cy') throw new Error('历史记录工作台无效')
  return {
    workspaceId: textValue(row, 'workspaceId'),
    ownerNamespace: textValue(row, 'ownerNamespace'),
    workbench: 'cy',
    projectId: textValue(row, 'projectId'),
  }
}

export function scopeColumns(scope: ProjectHistoryScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

export function historyRecordOf(row: Row): import('./types.ts').ProjectHistoryRecord {
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    versionNo: integerValue(row, 'versionNo'),
    title: textValue(row, 'title'),
    styleName: textValue(row, 'styleName'),
    category: textValue(row, 'category'),
    fileName: textValue(row, 'fileName'),
    sourceEditId: textValue(row, 'sourceEditId'),
    sourceFlowVersion: integerValue(row, 'sourceFlowVersion'),
    sourceApprovalId: optionalText(row, 'sourceApprovalId'),
    renderId: textValue(row, 'renderId'),
    outputVersionId: textValue(row, 'outputVersionId'),
    outputSha256: textValue(row, 'outputSha256'),
    outputBytes: integerValue(row, 'outputBytes'),
    width: integerValue(row, 'width'),
    height: integerValue(row, 'height'),
    fps: integerValue(row, 'fps'),
    frames: integerValue(row, 'frames'),
    durationSeconds: floatValue(row, 'durationSeconds'),
    deletedAt: optionalIso(row, 'deletedAt'),
    deletedByUserId: optionalText(row, 'deletedByUserId'),
    expiresAt: optionalIso(row, 'expiresAt'),
    restoredAt: optionalIso(row, 'restoredAt'),
    restoredByUserId: optionalText(row, 'restoredByUserId'),
    purgedAt: optionalIso(row, 'purgedAt'),
    purgedByUserId: optionalText(row, 'purgedByUserId'),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt, 'createdAt'),
    updatedAt: isoValue(row.updatedAt, 'updatedAt'),
  }
}

export function historyReferenceOf(row: Row): ProjectHistoryReferenceRecord {
  const state = row.state
  if (state !== 'active' && state !== 'released') throw new Error('历史引用状态无效')
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    historyId: textValue(row, 'historyId'),
    holderId: textValue(row, 'holderId'),
    state: state as ProjectHistoryReferenceState,
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt, 'createdAt'),
    releasedByUserId: optionalText(row, 'releasedByUserId'),
    releasedAt: optionalIso(row, 'releasedAt'),
  }
}

export function historyAccessGrantOf(row: Row): ProjectHistoryAccessGrantRecord {
  const purpose = row.purpose
  if (purpose !== 'preview' && purpose !== 'download') throw new Error('历史访问授权用途无效')
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    historyId: textValue(row, 'historyId'),
    purpose,
    expiresAt: isoValue(row.expiresAt, 'expiresAt'),
    revokedAt: optionalIso(row, 'revokedAt'),
    revokedByUserId: optionalText(row, 'revokedByUserId'),
    revokeReason: optionalText(row, 'revokeReason'),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt, 'createdAt'),
  }
}

export function historyCreateData(input: {
  id: string
  scope: ProjectHistoryScope
  versionNo: number
  title: string
  styleName: string
  category: string
  fileName: string
  sourceEditId: string
  sourceFlowVersion: number
  sourceApprovalId: string | null
  renderId: string
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
  createdByUserId: string
  createdAt: Date
}): Row {
  return {
    id: input.id,
    ...scopeColumns(input.scope),
    versionNo: input.versionNo,
    title: input.title,
    styleName: input.styleName,
    category: input.category,
    fileName: input.fileName,
    sourceEditId: input.sourceEditId,
    sourceFlowVersion: input.sourceFlowVersion,
    sourceApprovalId: input.sourceApprovalId,
    renderId: input.renderId,
    outputVersionId: input.outputVersionId,
    outputSha256: input.outputSha256,
    outputBytes: BigInt(input.outputBytes),
    width: input.width,
    height: input.height,
    fps: input.fps,
    frames: input.frames,
    durationSeconds: input.durationSeconds,
    deletedAt: null,
    deletedByUserId: null,
    expiresAt: null,
    restoredAt: null,
    restoredByUserId: null,
    purgedAt: null,
    purgedByUserId: null,
    createdByUserId: input.createdByUserId,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
  }
}

export function historyReferenceCreateData(input: {
  id: string
  scope: ProjectHistoryScope
  historyId: string
  holderId: string
  createdByUserId: string
  createdAt: Date
}): Row {
  return {
    id: input.id,
    ...scopeColumns(input.scope),
    historyId: input.historyId,
    holderId: input.holderId,
    state: 'active',
    createdByUserId: input.createdByUserId,
    createdAt: input.createdAt,
    releasedByUserId: null,
    releasedAt: null,
  }
}

export function historyGrantCreateData(input: {
  id: string
  scope: ProjectHistoryScope
  historyId: string
  purpose: 'preview' | 'download'
  expiresAt: Date
  createdByUserId: string
  createdAt: Date
}): Row {
  return {
    id: input.id,
    ...scopeColumns(input.scope),
    historyId: input.historyId,
    purpose: input.purpose,
    expiresAt: input.expiresAt,
    revokedAt: null,
    revokedByUserId: null,
    revokeReason: null,
    createdByUserId: input.createdByUserId,
    createdAt: input.createdAt,
  }
}
