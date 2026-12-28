import { isJmPurpose } from './jm/policy.js'
import type {
  JmTaskDeletionRecord,
  JmTaskDeletionState,
  JmTaskDeletionSummary,
  JmTaskDeletionTraceRecord,
} from './jm/recycle-types.js'
import {
  dateValue,
  numberValue,
  optionalDate,
  optionalNumber,
  optionalText,
  text,
  workbenchValue,
} from './jm-store-records.js'

type Row = Record<string, unknown>

function deletionState(value: unknown): JmTaskDeletionState {
  if (value === 'deleted' || value === 'restored' || value === 'purging' || value === 'purged') {
    return value
  }
  throw new Error('JM 任务回收站状态损坏')
}

function recordValue(value: unknown, key: string): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  throw new Error(`JM 记录字段 ${key} 损坏`)
}

function dateText(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string' && value.length > 0) return value
  throw new Error(`JM 记录时间 ${key} 损坏`)
}

function deletionSummary(raw: unknown): JmTaskDeletionSummary {
  const entry = recordValue(raw, 'summary')
  const media = recordValue(entry.media, 'summary.media')
  const kind = entry.kind
  if (!isJmPurpose(kind)) throw new Error('JM 任务回收站摘要类型损坏')
  const person = media.person
  const voice = media.voice
  if (typeof person !== 'boolean' || typeof voice !== 'boolean') {
    throw new Error('JM 任务回收站摘要媒体损坏')
  }
  return {
    id: text(entry, 'id'),
    projectId: text(entry, 'projectId'),
    name: text(entry, 'name'),
    kind,
    scriptLength: numberValue(entry, 'scriptLength'),
    sceneLength: numberValue(entry, 'sceneLength'),
    speed: numberValue(entry, 'speed'),
    budget: numberValue(entry, 'budget'),
    credit_budget: optionalNumber(entry, 'credit_budget'),
    spent: numberValue(entry, 'spent'),
    version: numberValue(entry, 'version'),
    libraryId: optionalText(entry, 'libraryId'),
    libraryName: optionalText(entry, 'libraryName'),
    modelProfileKey: optionalText(entry, 'modelProfileKey'),
    modelConfigVersion: optionalNumber(entry, 'modelConfigVersion'),
    media: { person, voice },
    round_number: optionalNumber(entry, 'round_number') ?? 1,
    round_key: optionalText(entry, 'round_key') ?? 'r1',
    createdAt: dateText(entry, 'createdAt'),
    updatedAt: dateText(entry, 'updatedAt'),
  }
}

function deletionTrace(raw: unknown): JmTaskDeletionTraceRecord[] {
  if (!Array.isArray(raw)) throw new Error('JM 任务回收站追溯损坏')
  return raw.map((item) => {
    const entry = recordValue(item, 'trace')
    const action = entry.action
    if (action !== 'deleted' && action !== 'restored' && action !== 'purged') {
      throw new Error('JM 任务回收站追溯操作损坏')
    }
    return {
      action,
      at: dateText(entry, 'at'),
      actorUserId: text(entry, 'actorUserId'),
      version: numberValue(entry, 'version'),
    }
  })
}

export function toJmTaskDeletionRecord(row: Row): JmTaskDeletionRecord {
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    projectId: text(row, 'projectId'),
    state: deletionState(row.state),
    summary: deletionSummary(row.summary),
    trace: deletionTrace(row.trace),
    deletedAt: dateValue(row, 'deletedAt'),
    deletedByUserId: text(row, 'deletedByUserId'),
    restoredAt: optionalDate(row, 'restoredAt'),
    restoredByUserId: optionalText(row, 'restoredByUserId'),
    purgeStartedAt: optionalDate(row, 'purgeStartedAt'),
    purgedAt: optionalDate(row, 'purgedAt'),
    purgedByUserId: optionalText(row, 'purgedByUserId'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
  }
}
