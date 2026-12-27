import {
  parsePromptParameters,
  sha256Text,
  type JsonValue,
  type PromptCategory,
  type PromptDeletion,
  type PromptEntry,
  type PromptEntrySourceKind,
  type PromptGenerationSnapshot,
  type PromptScope,
} from './prompts/index.js'

export type Row = Record<string, unknown>

function stringField(row: Row, key: string, label: string): string {
  const value = row[key]
  if (typeof value === 'string' && value.length > 0) return value
  throw new Error(`${label}字段 ${key} 损坏`)
}

function textField(row: Row, key: string, label: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  throw new Error(`${label}字段 ${key} 损坏`)
}

function nullableStringField(row: Row, key: string, label: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error(`${label}字段 ${key} 损坏`)
}

function booleanField(row: Row, key: string, label: string): boolean {
  const value = row[key]
  if (typeof value === 'boolean') return value
  throw new Error(`${label}字段 ${key} 损坏`)
}

function integerField(row: Row, key: string, label: string, min: number): number {
  const value = row[key]
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= min) return value
  throw new Error(`${label}字段 ${key} 损坏`)
}

function dateField(row: Row, key: string, label: string): string {
  const value = row[key]
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString()
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return value
  throw new Error(`${label}时间字段 ${key} 损坏`)
}

function tagsField(row: Row, label: string): string[] {
  const value = row.tags
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error(`${label}标签字段损坏`)
  }
  return [...value]
}

function sourceKindField(value: unknown, label: string): PromptEntrySourceKind {
  if (value === 'local' || value === 'external') return value
  throw new Error(`${label}来源字段损坏`)
}

export function scopeWhere(scope: PromptScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

export function categoryVersion(row: Row): number {
  return integerField(row, 'version', '提示词分类', 1)
}

export function categoryView(row: Row): PromptCategory {
  const sourceKind = row.sourceKind
  if (sourceKind !== 'system' && sourceKind !== 'custom' && sourceKind !== 'external') {
    throw new Error('提示词分类来源字段损坏')
  }
  return {
    id: stringField(row, 'id', '提示词分类'),
    code: stringField(row, 'code', '提示词分类'),
    name: stringField(row, 'name', '提示词分类'),
    description: textField(row, 'description', '提示词分类'),
    sourceKind,
    sourceUrl: nullableStringField(row, 'sourceUrl', '提示词分类'),
    revision: textField(row, 'revision', '提示词分类'),
    enabled: booleanField(row, 'enabled', '提示词分类'),
    version: integerField(row, 'version', '提示词分类', 1),
    createdAt: dateField(row, 'createdAt', '提示词分类'),
    updatedAt: dateField(row, 'updatedAt', '提示词分类'),
  }
}

export function promptView(row: Row): PromptEntry {
  const sourceKind = sourceKindField(row.sourceKind, '提示词记录')
  const existingTags = tagsField(row, '提示词记录')
  return {
    id: stringField(row, 'id', '提示词记录'),
    title: stringField(row, 'title', '提示词记录'),
    promptText: textField(row, 'promptText', '提示词记录'),
    categoryCode: stringField(row, 'categoryCode', '提示词记录'),
    tags: existingTags,
    coverUrl: nullableStringField(row, 'coverUrl', '提示词记录'),
    sourceKind,
    externalKey: nullableStringField(row, 'externalKey', '提示词记录'),
    locallyEdited: booleanField(row, 'locallyEdited', '提示词记录'),
    version: integerField(row, 'version', '提示词记录', 1),
    createdAt: dateField(row, 'createdAt', '提示词记录'),
    updatedAt: dateField(row, 'updatedAt', '提示词记录'),
  }
}

export function promptDeletionView(row: Row): PromptDeletion {
  return {
    id: stringField(row, 'id', '提示词记录'),
    title: stringField(row, 'title', '提示词记录'),
    categoryCode: stringField(row, 'categoryCode', '提示词记录'),
    version: integerField(row, 'version', '提示词记录', 1),
    status: 'deleted',
    updatedAt: dateField(row, 'updatedAt', '提示词记录'),
    deletedAt: dateField(row, 'deletedAt', '提示词记录'),
  }
}

export function referenceView(row: Row): PromptGenerationSnapshot {
  const promptText = textField(row, 'promptText', '生成引用快照')
  const promptSha256 = stringField(row, 'promptSha256', '生成引用快照')
  if (sha256Text(promptText) !== promptSha256) throw new Error('生成引用快照文本摘要不一致')
  const parsed = parsePromptParameters(row.parameters)
  const parametersSha256 = stringField(row, 'parametersSha256', '生成引用快照')
  if (parsed.parametersHash !== parametersSha256) throw new Error('生成引用快照参数摘要不一致')
  return {
    id: stringField(row, 'id', '生成引用快照'),
    promptId: stringField(row, 'promptId', '生成引用快照'),
    promptTitle: stringField(row, 'promptTitle', '生成引用快照'),
    promptText,
    promptVersion: integerField(row, 'promptVersion', '生成引用快照', 1),
    categoryCode: stringField(row, 'categoryCode', '生成引用快照'),
    tags: tagsField(row, '生成引用快照'),
    promptSha256,
    parameters: parsed.parameters as JsonValue,
    parametersSha256,
    createdAt: dateField(row, 'createdAt', '生成引用快照'),
  }
}
