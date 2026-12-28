import type { JmEditorDraftRecord, JmRoundOutputRecord, JmTaskRoundRecord } from './jm/round-types.js'
import { dateValue, jsonObject, numberValue, text } from './jm-store-records.js'
import { workbenchValue } from './jm-store-records.js'
import type { JmJsonObject } from './jm/types.js'

type Row = Record<string, unknown>

function storedJsonObject(row: Row, key: string): JmJsonObject {
  const value = jsonObject(row, key)
  if (value === null) throw new Error(`JM 记录字段 ${key} 损坏`)
  return value as JmJsonObject
}

const OUTPUT_STRING_KEYS = [
  'composition_id',
  'file_name',
  'content_type',
  'sha256',
  'platform_version_id',
  'holder_id',
  'created_at',
] as const

const OUTPUT_NUMBER_KEYS = ['version_number', 'byte_size'] as const

function outputObjectOf(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('JM 轮次成片记录损坏')
  }
  const raw = value as Record<string, unknown>
  const stringsValid = OUTPUT_STRING_KEYS.every((key) => typeof raw[key] === 'string')
  const numbersValid = OUTPUT_NUMBER_KEYS.every((key) => typeof raw[key] === 'number')
  if (!stringsValid || !numbersValid) throw new Error('JM 轮次成片记录损坏')
  return raw
}

function storedOutput(value: unknown): JmRoundOutputRecord | null {
  if (value === null || value === undefined) return null
  const raw = outputObjectOf(value)
  return {
    composition_id: raw.composition_id as string,
    version_number: raw.version_number as number,
    file_name: raw.file_name as string,
    content_type: raw.content_type as string,
    byte_size: raw.byte_size as number,
    sha256: raw.sha256 as string,
    platform_version_id: raw.platform_version_id as string,
    holder_id: raw.holder_id as string,
    created_at: raw.created_at as string,
  }
}

function storedBool(row: Row, key: string): boolean {
  const value = row[key]
  if (typeof value === 'boolean') return value
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

function storedEditedAt(row: Row): number {
  const value = row.editedAt
  if (typeof value === 'bigint') {
    if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('JM 草稿时间损坏')
    return Number(value)
  }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
  throw new Error('JM 草稿时间损坏')
}

function storedRequestKey(row: Row): string | null {
  const value = row.requestKey
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error('JM 轮次请求键损坏')
}

export function toJmEditorDraftRecord(row: Row): JmEditorDraftRecord {
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    projectId: text(row, 'projectId'),
    roundKey: text(row, 'roundKey'),
    version: numberValue(row, 'version'),
    baseline: text(row, 'baseline'),
    snapshot: storedJsonObject(row, 'snapshot'),
    pending: storedBool(row, 'pending'),
    editedAt: storedEditedAt(row),
    checkpoint: text(row, 'checkpoint'),
    savedAt: dateValue(row, 'savedAt'),
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
  }
}

export function toJmTaskRoundRecord(row: Row): JmTaskRoundRecord {
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    projectId: text(row, 'projectId'),
    roundNumber: numberValue(row, 'roundNumber'),
    roundKey: text(row, 'roundKey'),
    name: text(row, 'name'),
    status: text(row, 'status'),
    archivedAt: dateValue(row, 'archivedAt'),
    feeCurrency: row.feeCurrency === 'CNY' ? 'CNY' : null,
    budget: numberValue(row, 'budget'),
    spent: numberValue(row, 'spent'),
    authorized: storedBool(row, 'authorized'),
    output: storedOutput(row.output),
    snapshot: storedJsonObject(row, 'snapshot'),
    requestKey: storedRequestKey(row),
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
  }
}
