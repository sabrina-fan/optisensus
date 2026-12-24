import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import {
  PromptError,
  type PromptCategory,
  type PromptEntry,
  type PromptScope,
  type PromptSyncEntry,
  type PromptSyncSummary,
} from './prompts/index.js'
import { categoryView, promptView, scopeWhere, type Row } from './prompt-store-records.js'

export type SyncCategoryInput = {
  scope: PromptScope
  code: string
  baseRevision: string
  revision: string
  entries: PromptSyncEntry[]
}

export type SyncCategoryResult = {
  category: PromptCategory
  summary: PromptSyncSummary
}

function syncConflict(): never {
  throw new PromptError('PROMPT_SYNC_CONFLICT', '外部提示词源冲突')
}

function keyMap(entries: readonly PromptEntry[]): Map<string, PromptEntry> {
  const result = new Map<string, PromptEntry>()
  for (const entry of entries) {
    if (entry.externalKey !== null) result.set(entry.externalKey, entry)
  }
  return result
}

async function createSyncedRow(
  transaction: BusinessModels,
  scope: PromptScope,
  categoryCode: string,
  entry: PromptSyncEntry,
  now: Date,
): Promise<void> {
  await transaction.promptEntry.create({
    data: {
      id: `prm_${randomUUID()}`,
      ...scopeWhere(scope),
      categoryCode,
      title: entry.title,
      promptText: entry.promptText,
      tags: entry.tags,
      coverUrl: entry.coverUrl,
      sourceKind: 'external',
      externalKey: entry.externalKey,
      locallyEdited: false,
      status: 'active',
      version: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
  })
}

async function updateSyncedRow(
  transaction: BusinessModels,
  scope: PromptScope,
  existing: PromptEntry,
  incoming: PromptSyncEntry,
  now: Date,
): Promise<void> {
  const updated = await transaction.promptEntry.updateMany({
    where: {
      id: existing.id,
      ...scopeWhere(scope),
      status: 'active',
      version: existing.version,
    },
    data: {
      title: incoming.title,
      promptText: incoming.promptText,
      tags: incoming.tags,
      coverUrl: incoming.coverUrl,
      locallyEdited: false,
      version: existing.version + 1,
      updatedAt: now,
    },
  })
  if (updated.count === 0) syncConflict()
}

async function removeSyncedRow(
  transaction: BusinessModels,
  scope: PromptScope,
  existing: PromptEntry,
  now: Date,
): Promise<void> {
  const updated = await transaction.promptEntry.updateMany({
    where: {
      id: existing.id,
      ...scopeWhere(scope),
      status: 'active',
      version: existing.version,
    },
    data: {
      status: 'deleted',
      deletedAt: now,
      updatedAt: now,
      version: existing.version + 1,
    },
  })
  if (updated.count === 0) syncConflict()
}

function assertSyncable(category: PromptCategory, baseRevision: string): void {
  if (category.sourceKind !== 'external') {
    throw new PromptError('PROMPT_SYNC_NOT_EXTERNAL', '仅外部提示词分类支持同步')
  }
  if (category.revision !== baseRevision) syncConflict()
}

async function applySyncEntries(
  transaction: BusinessModels,
  input: SyncCategoryInput,
  existing: readonly PromptEntry[],
  now: Date,
): Promise<PromptSyncSummary> {
  const existingByKey = keyMap(existing)
  const incomingKeys = new Set(input.entries.map((entry) => entry.externalKey))
  const summary: PromptSyncSummary = { created: 0, updated: 0, removed: 0 }
  for (const entry of input.entries) {
    const current = existingByKey.get(entry.externalKey)
    if (current) {
      await updateSyncedRow(transaction, input.scope, current, entry, now)
      summary.updated += 1
    } else {
      await createSyncedRow(transaction, input.scope, input.code, entry, now)
      summary.created += 1
    }
  }
  for (const current of existing) {
    if (current.externalKey !== null && !incomingKeys.has(current.externalKey)) {
      await removeSyncedRow(transaction, input.scope, current, now)
      summary.removed += 1
    }
  }
  return summary
}

export async function syncCategoryRecord(
  client: ConnectedBusinessClient,
  input: SyncCategoryInput,
): Promise<SyncCategoryResult> {
  return client.$transaction(async (transaction) => {
    const categoryRow: Row | null = await transaction.promptCategory.findFirst({
      where: { code: input.code, ...scopeWhere(input.scope) },
    })
    if (!categoryRow) throw new PromptError('PROMPT_CATEGORY_NOT_FOUND', '提示词分类不存在')
    const category = categoryView(categoryRow)
    assertSyncable(category, input.baseRevision)
    const edited = await transaction.promptEntry.findFirst({
      where: {
        ...scopeWhere(input.scope),
        categoryCode: input.code,
        sourceKind: 'external',
        locallyEdited: true,
      },
    })
    if (edited) syncConflict()
    const rows = await transaction.promptEntry.findMany({
      where: {
        ...scopeWhere(input.scope),
        categoryCode: input.code,
        status: 'active',
        sourceKind: 'external',
      },
    })
    const existing = rows.map(promptView)
    const now = new Date()
    const summary = await applySyncEntries(transaction, input, existing, now)
    const data: Row = {
      revision: input.revision,
      version: category.version + 1,
      updatedAt: now,
    }
    const updated = await transaction.promptCategory.updateMany({
      where: {
        id: category.id,
        ...scopeWhere(input.scope),
        version: category.version,
      },
      data,
    })
    if (updated.count === 0) syncConflict()
    return { category: categoryView({ ...categoryRow, ...data }), summary }
  })
}
