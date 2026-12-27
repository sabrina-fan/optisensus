import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import {
  searchPromptLibrary,
  PromptError,
  type PromptDeletion,
  type PromptEntry,
  type PromptEntryChanges,
  type PromptListQuery,
  type PromptListResult,
  type PromptScope,
} from './prompts/index.js'
import { categoryRowByCode, requireCategoryWriter } from './prompt-store-categories.js'
import { categoryView, promptDeletionView, promptView, scopeWhere, type Row } from './prompt-store-records.js'

export type CreatePromptInput = {
  scope: PromptScope
  categoryCode: string
  title: string
  promptText: string
  tags: string[]
  coverUrl: string | null
}

export type UpdatePromptInput = {
  scope: PromptScope
  promptId: string
  expectedVersion: number
  changes: PromptEntryChanges
}

export type DeletePromptInput = {
  scope: PromptScope
  promptId: string
  expectedVersion: number
}

export type GetPromptInput = {
  scope: PromptScope
  promptId: string
}

export type ListPromptsInput = {
  scope: PromptScope
  query: PromptListQuery
}

async function requireCategory(
  client: BusinessModels,
  scope: PromptScope,
  categoryCode: string,
): Promise<void> {
  const category = await categoryRowByCode(client, scope, categoryCode)
  if (!category) throw new PromptError('PROMPT_CATEGORY_NOT_FOUND', '提示词分类不存在')
  requireCategoryWriter(scope, categoryView(category).sourceKind)
}

async function activePromptRow(client: BusinessModels, scope: PromptScope, promptId: string): Promise<Row> {
  const row = await client.promptEntry.findFirst({
    where: { id: promptId, ...scopeWhere(scope), status: 'active' },
  })
  if (!row) throw new PromptError('PROMPT_NOT_FOUND', '提示词不存在')
  return row
}

function promptChangeData(
  changes: PromptEntryChanges,
  sourceKind: PromptEntry['sourceKind'],
  version: number,
  updatedAt: Date,
): Row {
  const data: Row = { version, updatedAt }
  if (changes.title !== undefined) data.title = changes.title
  if (changes.promptText !== undefined) data.promptText = changes.promptText
  if (changes.tags !== undefined) data.tags = changes.tags
  if (changes.categoryCode !== undefined) data.categoryCode = changes.categoryCode
  if (changes.coverUrl !== undefined) data.coverUrl = changes.coverUrl
  if (sourceKind === 'external') data.locallyEdited = true
  return data
}

async function conflictOrMissing(
  client: BusinessModels,
  scope: PromptScope,
  promptId: string,
): Promise<never> {
  const still = await client.promptEntry.findFirst({
    where: { id: promptId, ...scopeWhere(scope), status: 'active' },
  })
  if (!still) throw new PromptError('PROMPT_NOT_FOUND', '提示词不存在')
  throw new PromptError('PROMPT_VERSION_CONFLICT', '提示词版本已变化')
}

async function assertUpdated(
  client: BusinessModels,
  scope: PromptScope,
  promptId: string,
  count: number,
): Promise<void> {
  if (count === 0) await conflictOrMissing(client, scope, promptId)
}

// 外部键属于原分类。移走活条目后留下已删除的本地标记，同步才会拒绝按该键再插入。
async function retainExternalDeparture(
  transaction: BusinessModels,
  scope: PromptScope,
  current: PromptEntry,
  now: Date,
): Promise<void> {
  if (current.externalKey === null) return
  await transaction.promptEntry.create({
    data: {
      id: `prm_${randomUUID()}`,
      ...scopeWhere(scope),
      categoryCode: current.categoryCode,
      title: current.title,
      promptText: current.promptText,
      tags: current.tags,
      coverUrl: current.coverUrl,
      sourceKind: 'external',
      externalKey: current.externalKey,
      locallyEdited: true,
      status: 'deleted',
      version: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: now,
    },
  })
}

export async function createPromptRecord(
  client: ConnectedBusinessClient,
  input: CreatePromptInput,
): Promise<PromptEntry> {
  return client.$transaction(async (transaction) => {
    await requireCategory(transaction, input.scope, input.categoryCode)
    const now = new Date()
    const row = await transaction.promptEntry.create({
      data: {
        id: `prm_${randomUUID()}`,
        ...scopeWhere(input.scope),
        categoryCode: input.categoryCode,
        title: input.title,
        promptText: input.promptText,
        tags: input.tags,
        coverUrl: input.coverUrl,
        sourceKind: 'local',
        externalKey: null,
        locallyEdited: false,
        status: 'active',
        version: 1,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    })
    return promptView(row)
  })
}

export async function getPromptRecord(client: BusinessModels, input: GetPromptInput): Promise<PromptEntry> {
  return promptView(await activePromptRow(client, input.scope, input.promptId))
}

export async function updatePromptRecord(
  client: ConnectedBusinessClient,
  input: UpdatePromptInput,
): Promise<PromptEntry> {
  return client.$transaction(async (transaction) => {
    const existing = await activePromptRow(transaction, input.scope, input.promptId)
    const current = promptView(existing)
    await requireCategory(transaction, input.scope, current.categoryCode)
    if (current.version !== input.expectedVersion) {
      throw new PromptError('PROMPT_VERSION_CONFLICT', '提示词版本已变化')
    }
    const nextCategory = input.changes.categoryCode
    const relocating = nextCategory !== undefined && nextCategory !== current.categoryCode
    if (relocating) await requireCategory(transaction, input.scope, nextCategory)
    const now = new Date()
    const leavingExternal = relocating && current.sourceKind === 'external'
    if (leavingExternal) await retainExternalDeparture(transaction, input.scope, current, now)
    const data = promptChangeData(input.changes, current.sourceKind, input.expectedVersion + 1, now)
    if (leavingExternal) {
      data.sourceKind = 'local'
      data.externalKey = null
      data.locallyEdited = false
    }
    const updated = await transaction.promptEntry.updateMany({
      where: {
        id: input.promptId,
        ...scopeWhere(input.scope),
        status: 'active',
        version: input.expectedVersion,
      },
      data,
    })
    await assertUpdated(transaction, input.scope, input.promptId, updated.count)
    return promptView({ ...existing, ...data })
  })
}

export async function deletePromptRecord(
  client: ConnectedBusinessClient,
  input: DeletePromptInput,
): Promise<PromptDeletion> {
  return client.$transaction(async (transaction) => {
    const existing = await activePromptRow(transaction, input.scope, input.promptId)
    const current = promptView(existing)
    await requireCategory(transaction, input.scope, current.categoryCode)
    if (current.version !== input.expectedVersion) {
      throw new PromptError('PROMPT_VERSION_CONFLICT', '提示词版本已变化')
    }
    const now = new Date()
    const data: Row = {
      status: 'deleted',
      deletedAt: now,
      updatedAt: now,
      version: input.expectedVersion + 1,
    }
    if (current.sourceKind === 'external') data.locallyEdited = true
    const updated = await transaction.promptEntry.updateMany({
      where: {
        id: input.promptId,
        ...scopeWhere(input.scope),
        status: 'active',
        version: input.expectedVersion,
      },
      data,
    })
    await assertUpdated(transaction, input.scope, input.promptId, updated.count)
    return promptDeletionView({ ...existing, ...data })
  })
}

export async function listPromptRecords(
  client: BusinessModels,
  input: ListPromptsInput,
): Promise<PromptListResult> {
  const [categoryRows, entryRows] = await Promise.all([
    client.promptCategory.findMany({
      where: scopeWhere(input.scope),
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    client.promptEntry.findMany({
      where: { ...scopeWhere(input.scope), status: 'active' },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    }),
  ])
  return searchPromptLibrary({
    entries: entryRows.map(promptView),
    categories: categoryRows.map(categoryView),
    query: input.query,
  })
}
