import {
  JM_DURATION_SOURCES,
  JM_SHOOTING_MODES,
  JM_WORKBENCH,
  type JmBudgetRequestRecord,
  type JmDurationSource,
  type JmLibraryStatus,
  type JmPaceAnalysis,
  type JmPaceMeasurementRecord,
  type JmPaceMeasurementStatus,
  type JmPaceProfile,
  type JmPromptHistoryEntry,
  type JmShootingMode,
  type JmTailFrameState,
  type JmTiming,
} from './jm/types.js'
import type { TourSettings } from './jm/tour/types.ts'
import { storedRoundKey, storedRoundNumber } from './jm-store-round-values.js'
import { normalizeTourSettings } from './jm/tour/settings.ts'
import { JmError } from './jm/errors.js'
import { isJmPurpose, isMediaRole, storedAuthorization } from './jm/policy.js'
import { storedSegments } from './jm/segments.js'
import { storedGenerationState } from './jm/generation-types.js'
import { storedModelParameters } from './jm/task-policy.js'
import { MP005_PATTERNS } from './mp-005-contract-base.js'
import type {
  JmHoldOutboxRecord,
  JmLibraryAssetRecord,
  JmLibraryRecord,
  JmLibrarySettingRecord,
  JmLibraryUploadRecord,
  JmTaskMediaRecord,
  JmTaskRecord,
} from './jm/types.js'

export type Row = Record<string, unknown>

export function text(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

export function optionalText(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

export function numberValue(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') return Number(value)
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

export function optionalNumber(row: Row, key: string): number | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') return Number(value)
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

export function dateValue(row: Row, key: string): string {
  const value = row[key]
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error(`JM 记录时间 ${key} 损坏`)
}

export function optionalDate(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error(`JM 记录时间 ${key} 损坏`)
}

export function jsonObject(row: Row, key: string): Record<string, unknown> | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

function storedDurationSource(row: Row): JmDurationSource {
  const value = row.durationSource === undefined ? 'auto' : row.durationSource
  if (typeof value === 'string' && (JM_DURATION_SOURCES as readonly string[]).includes(value)) {
    return value as JmDurationSource
  }
  throw new Error('JM 任务时长来源损坏')
}

function storedExpectedSeconds(row: Row): number | null {
  const value = optionalNumber(row, 'expectedSeconds')
  if (value === null) return null
  if (!(value > 0) || value > 6000) throw new Error('JM 任务预计时长损坏')
  return value
}

function storedTiming(row: Row): JmTiming | null {
  const raw = jsonObject(row, 'timing')
  if (raw === null) return null
  if (
    typeof raw.source !== 'string' ||
    typeof raw.total_seconds !== 'number' ||
    typeof raw.segments !== 'number' ||
    typeof raw.speech_rate !== 'number'
  ) {
    throw new Error('JM 任务分段节奏损坏')
  }
  return {
    source: raw.source,
    total_seconds: raw.total_seconds,
    segments: raw.segments,
    speech_rate: raw.speech_rate,
  }
}

function storedPaceProfile(row: Row): JmPaceProfile | null {
  const raw = jsonObject(row, 'paceProfile')
  if (raw === null) return null
  if (
    typeof raw.speed !== 'number' ||
    typeof raw.sample_seconds !== 'number' ||
    typeof raw.spoken_characters !== 'number' ||
    typeof raw.source !== 'string' ||
    typeof raw.note !== 'string' ||
    typeof raw.analysis_id !== 'string' ||
    typeof raw.profile_key !== 'string'
  ) {
    throw new Error('JM 参考语速档案损坏')
  }
  return {
    speed: raw.speed,
    sample_seconds: raw.sample_seconds,
    spoken_characters: raw.spoken_characters,
    source: raw.source,
    note: raw.note,
    analysis_id: raw.analysis_id,
    profile_key: raw.profile_key,
  }
}

function storedPaceAnalysis(row: Row): JmPaceAnalysis | null {
  const raw = jsonObject(row, 'paceAnalysis')
  if (raw === null) return null
  if (
    typeof raw.analysis_id !== 'string' ||
    typeof raw.profile_key !== 'string' ||
    typeof raw.evidence !== 'object' ||
    raw.evidence === null ||
    Array.isArray(raw.evidence)
  ) {
    throw new Error('JM 参考语速证据损坏')
  }
  return {
    analysis_id: raw.analysis_id,
    profile_key: raw.profile_key,
    evidence: raw.evidence as unknown as JmPaceAnalysis['evidence'],
  }
}

function storedTourSettings(row: Row): TourSettings | null {
  const raw = jsonObject(row, 'tourSettings')
  if (raw === null) return null
  try {
    return normalizeTourSettings(raw)
  } catch (error) {
    if (error instanceof JmError) throw new Error('JM 任务场景带看设置损坏')
    throw error
  }
}

function storedShootingMode(row: Row): JmShootingMode {
  const value = row.shootingMode === undefined ? 'tripod' : row.shootingMode
  if (typeof value === 'string' && (JM_SHOOTING_MODES as readonly string[]).includes(value)) {
    return value as JmShootingMode
  }
  throw new Error('JM 任务拍摄机位损坏')
}

function storedWardrobe(row: Row): string {
  const value = row.wardrobe === undefined ? '' : row.wardrobe
  if (typeof value === 'string') return value
  throw new Error('JM 任务服装描述损坏')
}

function storedTailFrameState(row: Row): JmTailFrameState | null {
  const raw = jsonObject(row, 'tailFrameState')
  if (raw === null) return null
  if (!Array.isArray(raw.history)) throw new Error('JM 尾帧缓存记录损坏')
  return raw as unknown as JmTailFrameState
}

function storedPromptHistory(row: Row): JmPromptHistoryEntry[] {
  const value = row.promptHistory === undefined ? [] : row.promptHistory
  if (Array.isArray(value)) return value as JmPromptHistoryEntry[]
  throw new Error('JM 提示词历史记录损坏')
}

function storedBudgetRequests(row: Row): JmBudgetRequestRecord[] {
  const value = row.budgetRequests === undefined ? [] : row.budgetRequests
  if (Array.isArray(value)) return value as JmBudgetRequestRecord[]
  throw new Error('JM 预算预留记录损坏')
}

export function workbenchValue(row: Row): typeof JM_WORKBENCH {
  if (text(row, 'workbench') !== JM_WORKBENCH) throw new Error('JM 记录工作台损坏')
  return JM_WORKBENCH
}

export function toJmLibraryRecord(row: Row): JmLibraryRecord {
  const purpose = row.purpose
  if (!isJmPurpose(purpose)) throw new Error('JM 素材用途损坏')
  const status = row.status
  if (status !== 'active' && status !== 'deleted') throw new Error('JM 素材状态损坏')
  return {
    id: text(row, 'id'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    name: text(row, 'name'),
    purpose,
    authorization: storedAuthorization(row.authorization),
    assetRevision: numberValue(row, 'assetRevision'),
    status: status satisfies JmLibraryStatus,
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
    deletedAt: optionalDate(row, 'deletedAt'),
    deletedByUserId: optionalText(row, 'deletedByUserId'),
  }
}

export function toJmLibraryAssetRecord(row: Row): JmLibraryAssetRecord {
  const role = row.role
  if (!isMediaRole(role)) throw new Error('JM 素材角色损坏')
  return {
    id: text(row, 'id'),
    libraryId: text(row, 'libraryId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    role,
    fileName: text(row, 'fileName'),
    contentType: text(row, 'contentType'),
    byteSize: numberValue(row, 'byteSize'),
    sha256: text(row, 'sha256'),
    platformVersionId: text(row, 'platformVersionId'),
    platformUploadId: optionalText(row, 'platformUploadId'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
  }
}

export function toJmLibraryUploadRecord(row: Row): JmLibraryUploadRecord {
  const role = row.role
  if (!isMediaRole(role)) throw new Error('JM 上传角色损坏')
  const status = row.status
  if (status !== 'pending' && status !== 'registered') throw new Error('JM 上传状态损坏')
  return {
    id: text(row, 'id'),
    libraryId: text(row, 'libraryId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    role,
    fileName: text(row, 'fileName'),
    contentType: text(row, 'contentType'),
    byteSize: numberValue(row, 'byteSize'),
    status,
    platformVersionId: optionalText(row, 'platformVersionId'),
    sha256: optionalText(row, 'sha256'),
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
  }
}

export function toJmLibrarySettingRecord(row: Row): JmLibrarySettingRecord {
  return {
    id: text(row, 'id'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    defaultLibraryId: optionalText(row, 'defaultLibraryId'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
  }
}

function storedModelSelection(row: Row): {
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: JmTaskRecord['modelParameters']
} {
  const key = optionalText(row, 'modelProfileKey')
  const parsedVersion = optionalNumber(row, 'modelConfigVersion')
  if ((key === null) !== (parsedVersion === null)) throw new Error('JM 任务模型选择损坏')
  if (key !== null && !MP005_PATTERNS.profileKey.test(key)) throw new Error('JM 任务模型键损坏')
  if (parsedVersion !== null && (!Number.isSafeInteger(parsedVersion) || parsedVersion < 1)) {
    throw new Error('JM 任务模型版本损坏')
  }
  const parameters = storedModelParameters(row.modelParameters)
  if (key === null && Object.keys(parameters).length > 0) throw new Error('JM 任务模型参数损坏')
  return { modelProfileKey: key, modelConfigVersion: parsedVersion, modelParameters: parameters }
}

export function toJmTaskRecord(row: Row): JmTaskRecord {
  const kind = row.kind
  if (!isJmPurpose(kind)) throw new Error('JM 任务类型损坏')
  const selection = storedModelSelection(row)
  return {
    id: text(row, 'id'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    projectId: text(row, 'projectId'),
    name: text(row, 'name'),
    kind,
    script: text(row, 'script'),
    scene: text(row, 'scene'),
    speed: numberValue(row, 'speed'),
    budget: numberValue(row, 'budget'),
    spent: numberValue(row, 'spent'),
    segments: storedSegments(row.segments),
    durationSource: storedDurationSource(row),
    expectedSeconds: storedExpectedSeconds(row),
    timing: storedTiming(row),
    paceProfile: storedPaceProfile(row),
    paceAnalysis: storedPaceAnalysis(row),
    tourSettings: storedTourSettings(row),
    shootingMode: storedShootingMode(row),
    wardrobe: storedWardrobe(row),
    tailFrameState: storedTailFrameState(row),
    generationState: storedGenerationState(row.generationState ?? null),
    promptHistory: storedPromptHistory(row),
    budgetRequests: storedBudgetRequests(row),
    libraryId: optionalText(row, 'libraryId'),
    libraryName: optionalText(row, 'libraryName'),
    materialRevision: optionalText(row, 'materialRevision'),
    ...selection,
    createdByUserId: text(row, 'createdByUserId'),
    version: numberValue(row, 'version'),
    roundNumber: storedRoundNumber(row),
    roundKey: storedRoundKey(row),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
    deletedAt: optionalDate(row, 'deletedAt'),
    deletedByUserId: optionalText(row, 'deletedByUserId'),
  }
}

export function toJmPaceMeasurementRecord(row: Row): JmPaceMeasurementRecord {
  const status = row.status
  if (status !== 'succeeded' && status !== 'rejected' && status !== 'failed') {
    throw new Error('JM 语速测量状态损坏')
  }
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    projectId: text(row, 'projectId'),
    analysisId: optionalText(row, 'analysisId'),
    status: status satisfies JmPaceMeasurementStatus,
    profileKey: text(row, 'profileKey'),
    speed: optionalNumber(row, 'speed'),
    spokenCharacters: optionalNumber(row, 'spokenCharacters'),
    effectiveMs: optionalNumber(row, 'effectiveMs'),
    errorCode: optionalText(row, 'errorCode'),
    errorMessage: optionalText(row, 'errorMessage'),
    evidence: (jsonObject(row, 'evidence') as JmPaceMeasurementRecord['evidence']) ?? null,
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: dateValue(row, 'createdAt'),
  }
}

export function toJmTaskMediaRecord(row: Row): JmTaskMediaRecord {
  const role = row.role
  if (!isMediaRole(role)) throw new Error('JM 任务媒体角色损坏')
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    projectId: text(row, 'projectId'),
    role,
    sourceLibraryId: text(row, 'sourceLibraryId'),
    sourceLibraryName: text(row, 'sourceLibraryName'),
    sourceLibraryRevision: numberValue(row, 'sourceLibraryRevision'),
    platformVersionId: text(row, 'platformVersionId'),
    holderId: text(row, 'holderId'),
    fileName: text(row, 'fileName'),
    contentType: text(row, 'contentType'),
    byteSize: numberValue(row, 'byteSize'),
    sha256: text(row, 'sha256'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
  }
}

export function toJmHoldOutboxRecord(row: Row): JmHoldOutboxRecord {
  if (text(row, 'operation') !== 'release') throw new Error('JM 持有出箱操作损坏')
  const status = row.status
  if (status !== 'pending' && status !== 'done') throw new Error('JM 持有出箱状态损坏')
  return {
    id: text(row, 'id'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    platformVersionId: text(row, 'platformVersionId'),
    holderId: text(row, 'holderId'),
    operation: 'release',
    status,
    attempts: numberValue(row, 'attempts'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
    completedAt: optionalDate(row, 'completedAt'),
  }
}
