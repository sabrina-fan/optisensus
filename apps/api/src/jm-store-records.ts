import { JM_WORKBENCH, type JmLibraryStatus } from './jm/types.js'
import { isJmPurpose, isMediaRole, storedAuthorization } from './jm/policy.js'
import { storedSegments } from './jm/segments.js'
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

type Row = Record<string, unknown>

function text(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

function optionalText(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

function numberValue(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') return Number(value)
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

function optionalNumber(row: Row, key: string): number | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') return Number(value)
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

function dateValue(row: Row, key: string): string {
  const value = row[key]
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error(`JM 记录时间 ${key} 损坏`)
}

function optionalDate(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error(`JM 记录时间 ${key} 损坏`)
}

function workbenchValue(row: Row): typeof JM_WORKBENCH {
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
    libraryId: optionalText(row, 'libraryId'),
    libraryName: optionalText(row, 'libraryName'),
    materialRevision: optionalText(row, 'materialRevision'),
    ...selection,
    createdByUserId: text(row, 'createdByUserId'),
    version: numberValue(row, 'version'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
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
