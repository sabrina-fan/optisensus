import { optionalNumber } from './jm-store-records.js'
import type { JmBeginTranscriptionStoreInput } from './jm-store-types.js'
import { storedModelParameters } from './jm/task-policy.js'
import {
  JM_WORKBENCH,
  type JmJsonObject,
  type JmPunctuationChangeRecord,
  type JmTaskBenchmarkRecord,
  type JmTranscribeModel,
  type JmTranscriptionBackupRecord,
  type JmTranscriptionErrorRecord,
  type JmTranscriptionProgressRecord,
  type JmTranscriptionRecord,
  type JmTranscriptionSegmentRecord,
  type JmTranscriptionStatus,
  type JmTranscriptionTimelineSummaryRecord,
} from './jm/types.js'

type Row = Record<string, unknown>

function text(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  throw new Error(`JM 转写记录字段 ${key} 损坏`)
}

function looseText(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

function optionalText(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error(`JM 转写记录字段 ${key} 损坏`)
}

function numberValue(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') return Number(value)
  throw new Error(`JM 转写记录数字 ${key} 损坏`)
}

function dateValue(row: Row, key: string): string {
  const value = row[key]
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error(`JM 转写记录时间 ${key} 损坏`)
}

function optionalDate(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error(`JM 转写记录时间 ${key} 损坏`)
}

function workbenchValue(row: Row): typeof JM_WORKBENCH {
  if (text(row, 'workbench') !== JM_WORKBENCH) throw new Error('JM 转写记录工作台损坏')
  return JM_WORKBENCH
}

function statusValue(value: unknown): JmTranscriptionStatus {
  const statuses: readonly JmTranscriptionStatus[] = [
    'queued',
    'normalizing',
    'transcribing',
    'saving',
    'succeeded',
    'failed',
    'cancelled',
  ]
  if (typeof value === 'string' && (statuses as readonly string[]).includes(value)) {
    return value as JmTranscriptionStatus
  }
  throw new Error('JM 转写状态损坏')
}

function transcribeModelValue(value: unknown): JmTranscribeModel {
  if (value === 'small' || value === 'medium') return value
  throw new Error('JM 转写模型损坏')
}

function arrayValue(row: Row, key: string): unknown[] {
  const value = row[key]
  if (Array.isArray(value)) return value
  throw new Error(`JM 转写数组 ${key} 损坏`)
}

function objectValue(value: unknown, label: string): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  throw new Error(`JM 转写对象 ${label} 损坏`)
}

function nullableObject(value: unknown, label: string): Record<string, unknown> | null {
  if (value === null || value === undefined) return null
  return objectValue(value, label)
}

function progressStage(value: unknown): JmTranscriptionProgressRecord['stage'] {
  const stages = ['queued', 'extracting', 'loading', 'decoding', 'saving', 'complete', 'failed'] as const
  if (typeof value === 'string' && (stages as readonly string[]).includes(value)) {
    return value as JmTranscriptionProgressRecord['stage']
  }
  throw new Error('JM 转写进度阶段损坏')
}

function nullableNumberValue(row: Row, key: string, label: string): number | null {
  const value = row[key]
  if (value === null) return null
  if (typeof value === 'number') return value
  throw new Error(`JM 转写${label}损坏`)
}

function progressRecord(value: unknown): JmTranscriptionProgressRecord | null {
  const row = nullableObject(value, 'progress')
  if (row === null) return null
  return {
    stage: progressStage(row.stage),
    message: looseText(row.message),
    startedAt: looseText(row.startedAt),
    stageStartedAt: looseText(row.stageStartedAt),
    advancedAt: looseText(row.advancedAt),
    updatedAt: looseText(row.updatedAt),
    processedSeconds: typeof row.processedSeconds === 'number' ? row.processedSeconds : 0,
    totalSeconds: nullableNumberValue(row, 'totalSeconds', '总时长'),
    percent: nullableNumberValue(row, 'percent', '百分比'),
  }
}

function errorRecord(value: unknown): JmTranscriptionErrorRecord | null {
  const row = nullableObject(value, 'error')
  if (row === null) return null
  return { code: looseText(row.code), message: looseText(row.message) }
}

function segmentRecord(value: unknown, index: number): JmTranscriptionSegmentRecord {
  const row = objectValue(value, 'segment')
  const beginMs = row.beginMs
  const endMs = row.endMs
  if (beginMs !== null && typeof beginMs !== 'number') throw new Error('JM 转写片段开始时间损坏')
  if (endMs !== null && typeof endMs !== 'number') throw new Error('JM 转写片段结束时间损坏')
  return {
    index: typeof row.index === 'number' ? row.index : index,
    text: looseText(row.text),
    rawText: looseText(row.rawText),
    beginMs: beginMs as number | null,
    endMs: endMs as number | null,
    needsReview: row.needsReview === true,
    reasons: stringArray(row.reasons),
    uncertainWords: stringArray(row.uncertainWords),
    timingGap: row.timingGap === true,
    timingReason: typeof row.timingReason === 'string' ? row.timingReason : null,
  }
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

function changeRecord(value: unknown): JmPunctuationChangeRecord {
  const row = objectValue(value, 'change')
  const startMs = row.startMs
  const endMs = row.endMs
  return {
    position: typeof row.position === 'number' ? row.position : 0,
    from: looseText(row.from),
    to: looseText(row.to),
    startMs: typeof startMs === 'number' ? startMs : null,
    endMs: typeof endMs === 'number' ? endMs : null,
    reason: looseText(row.reason),
  }
}

function backupRecord(value: unknown): JmTranscriptionBackupRecord {
  const row = objectValue(value, 'backup')
  return {
    fileName: looseText(row.fileName),
    text: looseText(row.text),
    createdAt: looseText(row.createdAt),
  }
}

function timelineSummaryRecord(value: unknown): JmTranscriptionTimelineSummaryRecord | null {
  const row = nullableObject(value, 'timelineSummary')
  if (row === null) return null
  return {
    schemaVersion: looseText(row.schemaVersion) || '1.0',
    sentenceCount: typeof row.sentenceCount === 'number' ? row.sentenceCount : 0,
    wordCount: typeof row.wordCount === 'number' ? row.wordCount : 0,
    gapCount: typeof row.gapCount === 'number' ? row.gapCount : 0,
    repeatedLinesPreserved: true,
  }
}

export function toJmTaskBenchmarkRecord(row: Row): JmTaskBenchmarkRecord {
  const status = row.status
  if (status !== 'pending' && status !== 'registered') throw new Error('JM 对标视频状态损坏')
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    projectId: text(row, 'projectId'),
    fileName: text(row, 'fileName'),
    contentType: text(row, 'contentType'),
    durationSeconds: optionalNumber(row, 'durationSeconds'),
    byteSize: numberValue(row, 'byteSize'),
    status,
    platformVersionId: optionalText(row, 'platformVersionId'),
    sha256: optionalText(row, 'sha256'),
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
  }
}

export function queuedFields(input: JmBeginTranscriptionStoreInput, dbNull: object) {
  return {
    id: input.id,
    createdByUserId: input.createdByUserId,
    status: 'queued',
    profileKey: input.profileKey,
    requestDigest: input.requestDigest ?? null,
    profileDigest: input.profileDigest ?? null,
    modelParameters: input.modelParameters,
    transcribeModel: input.transcribeModel,
    keywords: input.keywords,
    platformTranscriptionId: null,
    progress: input.progress,
    error: dbNull,
    completedAt: null,
    updatedAt: input.now,
  }
}

export function toJmTranscriptionRecord(row: Row): JmTranscriptionRecord {
  const timeline = nullableObject(row.timeline, 'timeline')
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    projectId: text(row, 'projectId'),
    status: statusValue(row.status),
    profileKey: optionalText(row, 'profileKey'),
    requestDigest: optionalText(row, 'requestDigest'),
    profileDigest: optionalText(row, 'profileDigest'),
    parameters: storedModelParameters(row.modelParameters),
    transcribeModel: transcribeModelValue(row.transcribeModel),
    keywords: text(row, 'keywords'),
    platformTranscriptionId: optionalText(row, 'platformTranscriptionId'),
    originalText: optionalText(row, 'originalText'),
    rawText: optionalText(row, 'rawText'),
    beforePunctuation: optionalText(row, 'beforePunctuation'),
    segments: arrayValue(row, 'segments').map(segmentRecord),
    punctuationChanges: arrayValue(row, 'punctuationChanges').map(changeRecord),
    timelineSummary: timelineSummaryRecord(row.timelineSummary),
    timeline: timeline as JmJsonObject | null,
    reviewCount: numberValue(row, 'reviewCount'),
    note: text(row, 'note'),
    progress: progressRecord(row.progress),
    error: errorRecord(row.error),
    backups: arrayValue(row, 'backups').map(backupRecord),
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
    completedAt: optionalDate(row, 'completedAt'),
  }
}
