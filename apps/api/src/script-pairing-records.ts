import type {
  DraftCorrection,
  DraftError,
  DraftOriginal,
  DraftStatus,
  ScriptDocumentRecord,
  ScriptDraftRecord,
  ScriptFormat,
  ScriptPairingChoice,
  ScriptPairingScope,
  ScriptPairingVideoRecord,
  SpeechModelSelection,
} from './script-pairing/types.js'

type Row = Record<string, unknown>

function objectValue(value: unknown, field: string): Row {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Row
  }
  throw new Error(`原片配稿记录缺少 ${field}`)
}

function nullableObject(value: unknown, field: string): Row | null {
  if (value === null) return null
  return objectValue(value, field)
}

function textValue(row: Row, field: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`原片配稿记录缺少 ${field}`)
  return value
}

function nullableText(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function isoValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error('原片配稿记录缺少时间')
}

function bytesValue(value: unknown, minimum = 1): number {
  const parsed = typeof value === 'bigint' ? Number(value) : typeof value === 'number' ? value : Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < minimum) throw new Error('原片配稿记录字节数无效')
  return parsed
}

function choiceValue(value: unknown): ScriptPairingChoice {
  if (value === 'auto' || value === 'none' || value === 'script') return value
  throw new Error('原片配稿记录选择无效')
}

function formatValue(value: unknown): ScriptFormat {
  if (value === 'txt' || value === 'md') return value
  throw new Error('原片配稿记录文案格式无效')
}

function statusValue(value: unknown): DraftStatus {
  if (value === 'generating' || value === 'ready' || value === 'failed') return value
  throw new Error('原片配稿记录底稿状态无效')
}

function scopeOf(row: Row): ScriptPairingScope {
  const workbench = textValue(row, 'workbench')
  if (workbench !== 'cy') throw new Error('原片配稿记录工作台无效')
  return {
    workspaceId: textValue(row, 'workspaceId'),
    ownerNamespace: textValue(row, 'ownerNamespace'),
    workbench,
    projectId: textValue(row, 'projectId'),
  }
}

export function scriptVideoRecord(row: Row): ScriptPairingVideoRecord {
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    assetId: textValue(row, 'assetId'),
    versionId: textValue(row, 'versionId'),
    fileName: textValue(row, 'fileName'),
    stem: textValue(row, 'stem'),
    sha256: textValue(row, 'sha256'),
    byteSize: bytesValue(row.byteSize),
    contentType: textValue(row, 'contentType'),
    choice: choiceValue(row.choice),
    scriptId: nullableText(row.scriptId),
    manuscriptText: nullableText(row.manuscriptText),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
    updatedAt: isoValue(row.updatedAt),
  }
}

export function scriptVideoRow(record: ScriptPairingVideoRecord): Row {
  return {
    id: record.id,
    workspaceId: record.scope.workspaceId,
    ownerNamespace: record.scope.ownerNamespace,
    workbench: record.scope.workbench,
    projectId: record.scope.projectId,
    assetId: record.assetId,
    versionId: record.versionId,
    fileName: record.fileName,
    stem: record.stem,
    sha256: record.sha256,
    byteSize: BigInt(record.byteSize),
    contentType: record.contentType,
    choice: record.choice,
    scriptId: record.scriptId,
    manuscriptText: record.manuscriptText,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

export function scriptDocumentRecord(row: Row): ScriptDocumentRecord {
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    fileName: textValue(row, 'fileName'),
    stem: textValue(row, 'stem'),
    format: formatValue(row.format),
    content: typeof row.content === 'string' ? row.content : '',
    sha256: textValue(row, 'sha256'),
    byteSize: bytesValue(row.byteSize, 0),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
    updatedAt: isoValue(row.updatedAt),
  }
}

export function scriptDocumentRow(record: ScriptDocumentRecord): Row {
  return {
    id: record.id,
    workspaceId: record.scope.workspaceId,
    ownerNamespace: record.scope.ownerNamespace,
    workbench: record.scope.workbench,
    projectId: record.scope.projectId,
    fileName: record.fileName,
    stem: record.stem,
    format: record.format,
    content: record.content,
    sha256: record.sha256,
    byteSize: BigInt(record.byteSize),
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

export function scriptDraftRecord(row: Row): ScriptDraftRecord {
  const original = nullableObject(row.originalJson, 'originalJson')
  const corrected = nullableObject(row.correctedJson, 'correctedJson')
  const error = nullableObject(row.errorJson, 'errorJson')
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    videoId: textValue(row, 'videoId'),
    transcriptionId: nullableText(row.transcriptionId),
    status: statusValue(row.status),
    model: objectValue(row.modelJson, 'modelJson') as unknown as SpeechModelSelection,
    original: original as unknown as DraftOriginal | null,
    corrected: corrected as unknown as DraftCorrection | null,
    revision: typeof row.revision === 'number' ? row.revision : Number(row.revision),
    error: error as unknown as DraftError | null,
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
    updatedAt: isoValue(row.updatedAt),
  }
}

export function scriptDraftRow(record: ScriptDraftRecord, dbNull: object): Row {
  return {
    id: record.id,
    workspaceId: record.scope.workspaceId,
    ownerNamespace: record.scope.ownerNamespace,
    workbench: record.scope.workbench,
    projectId: record.scope.projectId,
    videoId: record.videoId,
    transcriptionId: record.transcriptionId,
    status: record.status,
    modelJson: record.model,
    originalJson: record.original === null ? dbNull : record.original,
    correctedJson: record.corrected === null ? dbNull : record.corrected,
    revision: record.revision,
    errorJson: record.error === null ? dbNull : record.error,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

export type ScriptDraftPatch = {
  transcriptionId?: string | null
  status?: DraftStatus
  model?: SpeechModelSelection
  original?: DraftOriginal | null
  corrected?: DraftCorrection | null
  revision?: number
  error?: DraftError | null
  updatedAt?: string
}

function draftPatchMetadata(patch: ScriptDraftPatch, row: Row): void {
  if (patch.transcriptionId !== undefined) row.transcriptionId = patch.transcriptionId
  if (patch.status !== undefined) row.status = patch.status
  if (patch.model !== undefined) row.modelJson = patch.model
  if (patch.revision !== undefined) row.revision = patch.revision
  if (patch.updatedAt !== undefined) row.updatedAt = new Date(patch.updatedAt)
}

function draftPatchContent(patch: ScriptDraftPatch, dbNull: object, row: Row): void {
  if (patch.original !== undefined) row.originalJson = patch.original === null ? dbNull : patch.original
  if (patch.corrected !== undefined) {
    row.correctedJson = patch.corrected === null ? dbNull : patch.corrected
  }
  if (patch.error !== undefined) row.errorJson = patch.error === null ? dbNull : patch.error
}

export function scriptDraftPatchRow(patch: ScriptDraftPatch, dbNull: object): Row {
  const row: Row = {}
  draftPatchMetadata(patch, row)
  draftPatchContent(patch, dbNull, row)
  return row
}
