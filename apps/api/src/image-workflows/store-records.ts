import type { ModelInvocationInput } from '../mp-005-contract.js'
import type { ImageWorkflowConfig, ImageWorkflowItemStatus, ImageWorkflowRunStatus } from './domain.js'
import type { JsonValue } from '../templates/types.js'

export type Row = Record<string, unknown>

export type ImageWorkflowScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
}

export type ImageWorkflowBindingRecord = {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly canvasId: string
  readonly nodeId: string
  readonly templateId: string
  readonly templateVersion: number
  readonly templateName: string
  readonly templateSnapshot: JsonValue
  readonly templateSnapshotHash: string
  readonly config: ImageWorkflowConfig
  readonly canvasVersion: number
  readonly createdByUserId: string
  readonly createdAt: string
}

export type ImageWorkflowInvocationMeta = {
  readonly invocationId: string
  readonly status: string
  readonly purpose: string
  readonly profileKey: string
  readonly configVersion: number
  readonly provider: string
  readonly modelId: string
}

type ImageWorkflowResultRecord = {
  readonly generation: unknown
  readonly registered: readonly unknown[]
}

type ImageWorkflowItemError = {
  readonly code: string
  readonly message: string
}

export type ImageWorkflowItemRecord = {
  readonly id: string
  readonly runId: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly position: number
  readonly label: string
  readonly variables: Readonly<Record<string, string>>
  readonly prompt: string
  readonly parameters: Readonly<Record<string, unknown>>
  readonly status: ImageWorkflowItemStatus
  readonly invocationId: string | null
  readonly invocationMeta: ImageWorkflowInvocationMeta | null
  readonly result: ImageWorkflowResultRecord | null
  readonly error: ImageWorkflowItemError | null
  readonly submittedAt: string | null
  readonly completedAt: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export type ImageWorkflowRunRecord = {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly bindingId: string
  readonly canvasId: string
  readonly nodeId: string
  readonly templateId: string
  readonly templateVersion: number
  readonly templateName: string
  readonly templateSnapshot: JsonValue
  readonly templateSnapshotHash: string
  readonly config: ImageWorkflowConfig & {
    readonly expectedModel?: NonNullable<ModelInvocationInput['expectedModel']>
  }
  readonly canvasBaseVersion: number
  readonly idempotencyKey: string
  readonly requestHash: string
  readonly status: ImageWorkflowRunStatus
  readonly total: number
  readonly createdByUserId: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly completedAt: string | null
}

export type ImageWorkflowItemPatch = {
  readonly status?: ImageWorkflowItemStatus
  readonly invocationId?: string | null
  readonly invocationMeta?: ImageWorkflowInvocationMeta | null
  readonly result?: ImageWorkflowResultRecord | null
  readonly error?: ImageWorkflowItemError | null
  readonly submittedAt?: string | null
  readonly completedAt?: string | null
  readonly updatedAt: string
}

export type ImageWorkflowRunPatch = {
  readonly status: ImageWorkflowRunStatus
  readonly updatedAt: string
  readonly completedAt: string | null
}

export function scopeWhere(scope: ImageWorkflowScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'ic',
    projectId: scope.projectId,
  }
}

function stringField(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  throw new Error(`图片工作流记录字段 ${key} 损坏`)
}

function nullableStringField(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error(`图片工作流记录字段 ${key} 损坏`)
}

function numberField(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  throw new Error(`图片工作流记录字段 ${key} 损坏`)
}

function dateField(row: Row, key: string): string {
  const value = row[key]
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error(`图片工作流记录时间字段 ${key} 损坏`)
}

function nullableDateField(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  return dateField(row, key)
}

function jsonField<T>(row: Row, key: string): T {
  return row[key] as T
}

function bindingRecord(row: Row): ImageWorkflowBindingRecord {
  return {
    id: stringField(row, 'id'),
    workspaceId: stringField(row, 'workspaceId'),
    ownerNamespace: stringField(row, 'ownerNamespace'),
    projectId: stringField(row, 'projectId'),
    canvasId: stringField(row, 'canvasId'),
    nodeId: stringField(row, 'nodeId'),
    templateId: stringField(row, 'templateId'),
    templateVersion: numberField(row, 'templateVersion'),
    templateName: stringField(row, 'templateName'),
    templateSnapshot: jsonField<JsonValue>(row, 'templateSnapshotJson'),
    templateSnapshotHash: stringField(row, 'templateSnapshotHash'),
    config: jsonField<ImageWorkflowConfig>(row, 'configJson'),
    canvasVersion: numberField(row, 'canvasVersion'),
    createdByUserId: stringField(row, 'createdByUserId'),
    createdAt: dateField(row, 'createdAt'),
  }
}

function itemRecord(row: Row): ImageWorkflowItemRecord {
  const invocationMeta = row.invocationMetaJson
  const result = row.resultJson
  const error = row.errorJson
  return {
    id: stringField(row, 'id'),
    runId: stringField(row, 'runId'),
    workspaceId: stringField(row, 'workspaceId'),
    ownerNamespace: stringField(row, 'ownerNamespace'),
    projectId: stringField(row, 'projectId'),
    position: numberField(row, 'position'),
    label: stringField(row, 'label'),
    variables: jsonField<Record<string, string>>(row, 'variablesJson'),
    prompt: stringField(row, 'prompt'),
    parameters: jsonField<Record<string, unknown>>(row, 'parametersJson'),
    status: stringField(row, 'status') as ImageWorkflowItemStatus,
    invocationId: nullableStringField(row, 'invocationId'),
    invocationMeta:
      invocationMeta === null || invocationMeta === undefined
        ? null
        : (invocationMeta as ImageWorkflowInvocationMeta),
    result: result === null || result === undefined ? null : (result as ImageWorkflowResultRecord),
    error: error === null || error === undefined ? null : (error as ImageWorkflowItemError),
    submittedAt: nullableDateField(row, 'submittedAt'),
    completedAt: nullableDateField(row, 'completedAt'),
    createdAt: dateField(row, 'createdAt'),
    updatedAt: dateField(row, 'updatedAt'),
  }
}

function runRecord(row: Row): ImageWorkflowRunRecord {
  return {
    id: stringField(row, 'id'),
    workspaceId: stringField(row, 'workspaceId'),
    ownerNamespace: stringField(row, 'ownerNamespace'),
    projectId: stringField(row, 'projectId'),
    bindingId: stringField(row, 'bindingId'),
    canvasId: stringField(row, 'canvasId'),
    nodeId: stringField(row, 'nodeId'),
    templateId: stringField(row, 'templateId'),
    templateVersion: numberField(row, 'templateVersion'),
    templateName: stringField(row, 'templateName'),
    templateSnapshot: jsonField<JsonValue>(row, 'templateSnapshotJson'),
    templateSnapshotHash: stringField(row, 'templateSnapshotHash'),
    config: jsonField<ImageWorkflowConfig>(row, 'configJson'),
    canvasBaseVersion: numberField(row, 'canvasBaseVersion'),
    idempotencyKey: stringField(row, 'idempotencyKey'),
    requestHash: stringField(row, 'requestHash'),
    status: stringField(row, 'status') as ImageWorkflowRunStatus,
    total: numberField(row, 'total'),
    createdByUserId: stringField(row, 'createdByUserId'),
    createdAt: dateField(row, 'createdAt'),
    updatedAt: dateField(row, 'updatedAt'),
    completedAt: nullableDateField(row, 'completedAt'),
  }
}

function bindingData(record: ImageWorkflowBindingRecord): Row {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: 'ic',
    projectId: record.projectId,
    canvasId: record.canvasId,
    nodeId: record.nodeId,
    templateId: record.templateId,
    templateVersion: record.templateVersion,
    templateName: record.templateName,
    templateSnapshotJson: record.templateSnapshot,
    templateSnapshotHash: record.templateSnapshotHash,
    configJson: record.config,
    canvasVersion: record.canvasVersion,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

function runData(record: ImageWorkflowRunRecord): Row {
  return {
    id: record.id,
    ...scopeWhere(record),
    bindingId: record.bindingId,
    canvasId: record.canvasId,
    nodeId: record.nodeId,
    templateId: record.templateId,
    templateVersion: record.templateVersion,
    templateName: record.templateName,
    templateSnapshotJson: record.templateSnapshot,
    templateSnapshotHash: record.templateSnapshotHash,
    configJson: record.config,
    canvasBaseVersion: record.canvasBaseVersion,
    idempotencyKey: record.idempotencyKey,
    requestHash: record.requestHash,
    status: record.status,
    total: record.total,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
    completedAt: record.completedAt === null ? null : new Date(record.completedAt),
  }
}

function itemData(record: ImageWorkflowItemRecord, dbNull: object): Row {
  return {
    id: record.id,
    runId: record.runId,
    ...scopeWhere(record),
    position: record.position,
    label: record.label,
    variablesJson: record.variables,
    prompt: record.prompt,
    parametersJson: record.parameters,
    status: record.status,
    invocationId: record.invocationId,
    invocationMetaJson: record.invocationMeta ?? dbNull,
    resultJson: record.result ?? dbNull,
    errorJson: record.error ?? dbNull,
    submittedAt: record.submittedAt === null ? null : new Date(record.submittedAt),
    completedAt: record.completedAt === null ? null : new Date(record.completedAt),
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

function patchDate(value: unknown): Date | null {
  if (value === null) return null
  if (typeof value === 'string') return new Date(value)
  throw new Error('图片工作流记录时间字段损坏')
}

type PatchField = readonly [keyof ImageWorkflowItemPatch, string, (value: unknown, dbNull: object) => unknown]

const PATCH_FIELDS: readonly PatchField[] = [
  ['status', 'status', (value) => value],
  ['invocationId', 'invocationId', (value) => value],
  ['invocationMeta', 'invocationMetaJson', (value, dbNull) => value ?? dbNull],
  ['result', 'resultJson', (value, dbNull) => value ?? dbNull],
  ['error', 'errorJson', (value, dbNull) => value ?? dbNull],
  ['submittedAt', 'submittedAt', (value) => patchDate(value)],
  ['completedAt', 'completedAt', (value) => patchDate(value)],
]

function itemPatchData(patch: ImageWorkflowItemPatch, dbNull: object): Row {
  const data: Row = { updatedAt: new Date(patch.updatedAt) }
  for (const [key, column, encode] of PATCH_FIELDS) {
    const value = patch[key]
    if (value !== undefined) data[column] = encode(value, dbNull)
  }
  return data
}

export { bindingData, bindingRecord, itemData, itemPatchData, itemRecord, runData, runRecord }
