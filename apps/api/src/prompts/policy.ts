import { failPrompt } from './errors.ts'
import { parsePromptParameters } from './snapshot.ts'
import type {
  JsonValue,
  PromptCategoryChanges,
  PromptCategorySourceKind,
  PromptEntryChanges,
  PromptListQuery,
  PromptSyncEntry,
} from './types.ts'
import {
  assertAllowedKeys,
  baseRevisionValue,
  categoryCodeValue,
  categoryNameValue,
  coverUrlValue,
  descriptionValue,
  enabledValue,
  expectedVersionValue,
  externalKeyValue,
  hasOwnField,
  identifierParamValue,
  inputRecord,
  keywordValue,
  optionalCategoryValue,
  positiveIntQuery,
  promptTextValue,
  queryCategories,
  queryTags,
  revisionValue,
  sourceKindValue,
  sourceUrlValue,
  tagsValue,
  titleValue,
} from './validate.ts'

export type CreateCategoryPayload = {
  code: string
  name: string
  description: string
  sourceKind: PromptCategorySourceKind
  sourceUrl: string | null
  enabled: boolean
}

export type UpdateCategoryPayload = {
  expectedVersion: number
  changes: PromptCategoryChanges
}

export type CreatePromptPayload = {
  categoryCode: string
  title: string
  promptText: string
  tags: string[]
  coverUrl: string | null
}

export type UpdatePromptPayload = {
  expectedVersion: number
  changes: PromptEntryChanges
}

export type DeletePromptPayload = {
  expectedVersion: number
}

export type CreateReferencePayload = {
  parameters: JsonValue
}

export type SyncCategoryPayload = {
  baseRevision: string
  revision: string
  entries: PromptSyncEntry[]
}

function categoryChanges(record: Record<string, unknown>): PromptCategoryChanges {
  const changes: PromptCategoryChanges = {}
  if (hasOwnField(record, 'name')) changes.name = categoryNameValue(record.name)
  if (hasOwnField(record, 'description')) changes.description = descriptionValue(record.description)
  if (hasOwnField(record, 'sourceKind')) changes.sourceKind = sourceKindValue(record.sourceKind)
  if (hasOwnField(record, 'sourceUrl')) changes.sourceUrl = sourceUrlValue(record.sourceUrl)
  if (hasOwnField(record, 'enabled')) changes.enabled = enabledValue(record.enabled)
  if (Object.keys(changes).length === 0) {
    failPrompt('INVALID_PROMPT_INPUT', '分类更新参数至少包含一个可修改字段')
  }
  return changes
}

export function parseCreateCategoryBody(body: unknown): CreateCategoryPayload {
  const record = inputRecord(body, '分类参数')
  assertAllowedKeys(
    record,
    ['code', 'name'],
    ['description', 'sourceKind', 'sourceUrl', 'enabled'],
    '分类参数',
  )
  return {
    code: categoryCodeValue(record.code),
    name: categoryNameValue(record.name),
    description: record.description === undefined ? '' : descriptionValue(record.description),
    sourceKind: record.sourceKind === undefined ? 'custom' : sourceKindValue(record.sourceKind),
    sourceUrl: record.sourceUrl === undefined ? null : sourceUrlValue(record.sourceUrl),
    enabled: record.enabled === undefined ? true : enabledValue(record.enabled),
  }
}

export function parseUpdateCategoryBody(body: unknown): UpdateCategoryPayload {
  const record = inputRecord(body, '分类更新参数')
  assertAllowedKeys(
    record,
    ['expectedVersion'],
    ['name', 'description', 'sourceKind', 'sourceUrl', 'enabled'],
    '分类更新参数',
  )
  return {
    expectedVersion: expectedVersionValue(record.expectedVersion),
    changes: categoryChanges(record),
  }
}

export function parseCreatePromptBody(body: unknown): CreatePromptPayload {
  const record = inputRecord(body, '提示词参数')
  assertAllowedKeys(record, ['categoryCode', 'title', 'promptText'], ['tags', 'coverUrl'], '提示词参数')
  return {
    categoryCode: categoryCodeValue(record.categoryCode),
    title: titleValue(record.title),
    promptText: promptTextValue(record.promptText),
    tags: record.tags === undefined ? [] : tagsValue(record.tags),
    coverUrl: record.coverUrl === undefined ? null : coverUrlValue(record.coverUrl),
  }
}

function promptChanges(record: Record<string, unknown>): PromptEntryChanges {
  const changes: PromptEntryChanges = {}
  if (hasOwnField(record, 'title')) changes.title = titleValue(record.title)
  if (hasOwnField(record, 'promptText')) changes.promptText = promptTextValue(record.promptText)
  if (hasOwnField(record, 'tags')) changes.tags = tagsValue(record.tags)
  if (hasOwnField(record, 'categoryCode')) changes.categoryCode = categoryCodeValue(record.categoryCode)
  if (hasOwnField(record, 'coverUrl')) changes.coverUrl = coverUrlValue(record.coverUrl)
  if (Object.keys(changes).length === 0) {
    failPrompt('INVALID_PROMPT_INPUT', '提示词更新参数至少包含一个可修改字段')
  }
  return changes
}

export function parseUpdatePromptBody(body: unknown): UpdatePromptPayload {
  const record = inputRecord(body, '提示词更新参数')
  assertAllowedKeys(
    record,
    ['expectedVersion'],
    ['title', 'promptText', 'tags', 'categoryCode', 'coverUrl'],
    '提示词更新参数',
  )
  return {
    expectedVersion: expectedVersionValue(record.expectedVersion),
    changes: promptChanges(record),
  }
}

export function parseDeletePromptBody(body: unknown): DeletePromptPayload {
  const record = inputRecord(body, '提示词删除参数')
  assertAllowedKeys(record, ['expectedVersion'], [], '提示词删除参数')
  return { expectedVersion: expectedVersionValue(record.expectedVersion) }
}

export function parseListPromptsQuery(query: unknown): PromptListQuery {
  const record = inputRecord(query ?? {}, '提示词检索参数')
  assertAllowedKeys(
    record,
    [],
    ['keyword', 'category', 'tags', 'excludeCategories', 'page', 'pageSize'],
    '提示词检索参数',
  )
  const result: PromptListQuery = {
    tags: queryTags(record.tags),
    excludeCategories: queryCategories(record.excludeCategories),
    page: positiveIntQuery(record.page, '页码', 1, 1_000_000),
    pageSize: positiveIntQuery(record.pageSize, '每页数量', 20, 100),
  }
  const keyword = keywordValue(record.keyword)
  if (keyword !== undefined) result.keyword = keyword
  const category = optionalCategoryValue(record.category)
  if (category !== undefined) result.category = category
  return result
}

export function parseCreateReferenceBody(body: unknown): CreateReferencePayload {
  const record = inputRecord(body, '生成引用参数')
  assertAllowedKeys(record, ['parameters'], [], '生成引用参数')
  return { parameters: parsePromptParameters(record.parameters).parameters }
}

function syncEntry(value: unknown): PromptSyncEntry {
  const record = inputRecord(value, '外部同步条目')
  assertAllowedKeys(record, ['externalKey', 'title', 'promptText'], ['tags', 'coverUrl'], '外部同步条目')
  return {
    externalKey: externalKeyValue(record.externalKey),
    title: titleValue(record.title),
    promptText: promptTextValue(record.promptText),
    tags: record.tags === undefined ? [] : tagsValue(record.tags),
    coverUrl: record.coverUrl === undefined ? null : coverUrlValue(record.coverUrl),
  }
}

function syncEntries(value: unknown): PromptSyncEntry[] {
  if (!Array.isArray(value) || value.length > 500) {
    failPrompt('INVALID_PROMPT_INPUT', '外部同步条目列表不合法')
  }
  const result: PromptSyncEntry[] = []
  const keys = new Set<string>()
  for (const item of value) {
    const entry = syncEntry(item)
    if (keys.has(entry.externalKey)) failPrompt('INVALID_PROMPT_INPUT', '外部同步条目键重复')
    keys.add(entry.externalKey)
    result.push(entry)
  }
  return result
}

export function parseSyncCategoryBody(body: unknown): SyncCategoryPayload {
  const record = inputRecord(body, '分类同步参数')
  assertAllowedKeys(record, ['revision', 'entries'], ['baseRevision'], '分类同步参数')
  return {
    baseRevision: baseRevisionValue(record.baseRevision),
    revision: revisionValue(record.revision, 1),
    entries: syncEntries(record.entries),
  }
}

export function parseCategoryCodeParam(value: unknown): string {
  return categoryCodeValue(value)
}

export function parsePromptIdParam(value: unknown): string {
  return identifierParamValue(value, '提示词 ID')
}

export function parseReferenceIdParam(value: unknown): string {
  return identifierParamValue(value, '生成引用 ID')
}
