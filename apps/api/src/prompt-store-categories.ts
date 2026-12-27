import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import {
  PromptError,
  type PromptCategory,
  type PromptCategoryChanges,
  type PromptCategorySourceKind,
  type PromptScope,
} from './prompts/index.js'
import { categoryVersion, categoryView, scopeWhere, type Row } from './prompt-store-records.js'

export type CreateCategoryInput = {
  scope: PromptScope
  code: string
  name: string
  description: string
  sourceKind: PromptCategorySourceKind
  sourceUrl: string | null
  enabled: boolean
}

export type UpdateCategoryInput = {
  scope: PromptScope
  code: string
  expectedVersion: number
  changes: PromptCategoryChanges
}

export type ListCategoriesInput = {
  scope: PromptScope
}

function uniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

function categoryChangeData(changes: PromptCategoryChanges, version: number, updatedAt: Date): Row {
  const data: Row = { version, updatedAt }
  if (changes.name !== undefined) data.name = changes.name
  if (changes.description !== undefined) data.description = changes.description
  if (changes.sourceKind !== undefined) data.sourceKind = changes.sourceKind
  if (changes.sourceUrl !== undefined) data.sourceUrl = changes.sourceUrl
  if (changes.enabled !== undefined) data.enabled = changes.enabled
  return data
}

export async function categoryRowByCode(
  client: BusinessModels,
  scope: PromptScope,
  code: string,
): Promise<Row | null> {
  return client.promptCategory.findFirst({ where: { code, ...scopeWhere(scope) } })
}

export function requireCategoryWriter(scope: PromptScope, kind: PromptCategorySourceKind) {
  if (kind === 'system' && !scope.canManage)
    throw new PromptError('PROMPT_SYSTEM_FORBIDDEN', '无权维护系统提示词')
}

export async function createCategoryRecord(
  client: ConnectedBusinessClient,
  input: CreateCategoryInput,
): Promise<PromptCategory> {
  requireCategoryWriter(input.scope, input.sourceKind)
  const now = new Date()
  try {
    const row = await client.promptCategory.create({
      data: {
        id: `pct_${randomUUID()}`,
        ...scopeWhere(input.scope),
        code: input.code,
        name: input.name,
        description: input.description,
        sourceKind: input.sourceKind,
        sourceUrl: input.sourceUrl,
        revision: '',
        enabled: input.enabled,
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
    })
    return categoryView(row)
  } catch (error) {
    if (uniqueViolation(error)) {
      throw new PromptError('PROMPT_CATEGORY_CONFLICT', '提示词分类已存在')
    }
    throw error
  }
}

export async function updateCategoryRecord(
  client: ConnectedBusinessClient,
  input: UpdateCategoryInput,
): Promise<PromptCategory> {
  return client.$transaction(async (transaction) => {
    const existing = await transaction.promptCategory.findFirst({
      where: { code: input.code, ...scopeWhere(input.scope) },
    })
    if (!existing) throw new PromptError('PROMPT_CATEGORY_NOT_FOUND', '提示词分类不存在')
    const kind = categoryView(existing).sourceKind
    requireCategoryWriter(input.scope, kind)
    const target = input.changes.sourceKind ?? kind
    if ((target === 'system') !== (kind === 'system'))
      throw new PromptError('PROMPT_CATEGORY_CONFLICT', '不能变更系统分类归属')
    if (categoryVersion(existing) !== input.expectedVersion) {
      throw new PromptError('PROMPT_CATEGORY_VERSION_CONFLICT', '提示词分类版本已变化')
    }
    const data = categoryChangeData(input.changes, input.expectedVersion + 1, new Date())
    const updated = await transaction.promptCategory.updateMany({
      where: {
        id: existing.id,
        ...scopeWhere(input.scope),
        version: input.expectedVersion,
      },
      data,
    })
    if (updated.count === 0) {
      throw new PromptError('PROMPT_CATEGORY_VERSION_CONFLICT', '提示词分类版本已变化')
    }
    return categoryView({ ...existing, ...data })
  })
}

export async function listCategoryRecords(
  client: BusinessModels,
  input: ListCategoriesInput,
): Promise<PromptCategory[]> {
  const rows = await client.promptCategory.findMany({
    where: scopeWhere(input.scope),
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(categoryView)
}
