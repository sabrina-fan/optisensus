import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { assertPromptNoLeak } from './prompt-http-assertions.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

export {
  assertPromptFailure,
  assertPromptNoLeak,
  parametersSha256,
  sha256Text,
} from './prompt-http-assertions.mts'

export type PromptCategoryView = {
  id: string
  code: string
  name: string
  description: string
  sourceKind: 'custom' | 'external'
  sourceUrl: string | null
  revision: string
  enabled: boolean
  version: number
  createdAt: string
  updatedAt: string
}

export type PromptEntryView = {
  id: string
  title: string
  promptText: string
  categoryCode: string
  tags: string[]
  coverUrl: string | null
  sourceKind: 'local' | 'external'
  externalKey: string | null
  locallyEdited: boolean
  version: number
  createdAt: string
  updatedAt: string
}

export type PromptDeletionView = {
  id: string
  title: string
  categoryCode: string
  version: number
  status: 'deleted'
  updatedAt: string
  deletedAt: string
}

export type PromptReferenceView = {
  id: string
  promptId: string
  promptTitle: string
  promptText: string
  promptVersion: number
  categoryCode: string
  tags: string[]
  promptSha256: string
  parameters: unknown
  parametersSha256: string
  createdAt: string
}

export type PromptListResultView = {
  items: PromptEntryView[]
  tags: string[]
  categories: string[]
  total: number
  page: number
  pageSize: number
}

export type PromptListQueryInput = {
  keyword?: string
  category?: string
  tags?: readonly string[]
  excludeCategories?: readonly string[]
  page?: number
  pageSize?: number
}

export type SyncSummaryView = { created: number; updated: number; removed: number }

export type PromptRoutes = Pick<SyntheticGroup, 'workspaceId' | 'workbench' | 'account'>

export function promptsPath(group: PromptRoutes): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/prompts`
}

export function promptPath(group: PromptRoutes, promptId: string): string {
  return `${promptsPath(group)}/${promptId}`
}

export function categoriesPath(group: PromptRoutes): string {
  return `${promptsPath(group)}/categories`
}

export function categoryPath(group: PromptRoutes, code: string): string {
  return `${categoriesPath(group)}/${code}`
}

export function referencesPath(group: PromptRoutes): string {
  return `${promptsPath(group)}/references`
}

export function referencePath(group: PromptRoutes, referenceId: string): string {
  return `${referencesPath(group)}/${referenceId}`
}

function timestampField(value: unknown, label: string): string {
  assert.equal(typeof value, 'string', `${label} 应为时间字符串`)
  assert.ok(!Number.isNaN(Date.parse(String(value))), `${label} 应为有效时间`)
  return value as string
}

function recordField(value: unknown, label: string): Record<string, unknown> {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value), `${label} 应为对象`)
  return value as Record<string, unknown>
}

function stringList(value: unknown, label: string): string[] {
  assert.ok(Array.isArray(value), `${label} 应为数组`)
  assert.ok(
    value.every((item) => typeof item === 'string'),
    `${label} 应为字符串数组`,
  )
  return [...(value as string[])]
}

function parseCategory(value: unknown): PromptCategoryView {
  const row = recordField(value, '分类')
  assert.match(String(row.id), /^pct_/u)
  assert.ok(row.sourceKind === 'custom' || row.sourceKind === 'external')
  assert.ok(row.enabled === true || row.enabled === false)
  assert.equal(typeof row.version, 'number')
  assert.ok(row.sourceUrl === null || typeof row.sourceUrl === 'string')
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    description: String(row.description),
    sourceKind: row.sourceKind,
    sourceUrl: row.sourceUrl as string | null,
    revision: String(row.revision),
    enabled: row.enabled,
    version: row.version as number,
    createdAt: timestampField(row.createdAt, '分类 createdAt'),
    updatedAt: timestampField(row.updatedAt, '分类 updatedAt'),
  }
}

function parsePrompt(value: unknown): PromptEntryView {
  const row = recordField(value, '提示词')
  assert.match(String(row.id), /^prm_/u)
  assert.ok(row.sourceKind === 'local' || row.sourceKind === 'external')
  assert.ok(row.locallyEdited === true || row.locallyEdited === false)
  assert.equal(typeof row.version, 'number')
  assert.ok(row.externalKey === null || typeof row.externalKey === 'string')
  assert.ok(row.coverUrl === null || typeof row.coverUrl === 'string')
  return {
    id: String(row.id),
    title: String(row.title),
    promptText: String(row.promptText),
    categoryCode: String(row.categoryCode),
    tags: stringList(row.tags, '提示词标签'),
    coverUrl: row.coverUrl as string | null,
    sourceKind: row.sourceKind,
    externalKey: row.externalKey as string | null,
    locallyEdited: row.locallyEdited,
    version: row.version as number,
    createdAt: timestampField(row.createdAt, '提示词 createdAt'),
    updatedAt: timestampField(row.updatedAt, '提示词 updatedAt'),
  }
}

function parseDeletion(value: unknown): PromptDeletionView {
  const row = recordField(value, '提示词删除')
  assert.match(String(row.id), /^prm_/u)
  assert.equal(row.status, 'deleted')
  return {
    id: String(row.id),
    title: String(row.title),
    categoryCode: String(row.categoryCode),
    version: row.version as number,
    status: 'deleted',
    updatedAt: timestampField(row.updatedAt, '删除 updatedAt'),
    deletedAt: timestampField(row.deletedAt, '删除 deletedAt'),
  }
}

function parseReference(value: unknown): PromptReferenceView {
  const row = recordField(value, '生成引用')
  assert.match(String(row.id), /^pref_/u)
  assert.match(String(row.promptId), /^prm_/u)
  assert.equal(typeof row.promptVersion, 'number')
  return {
    id: String(row.id),
    promptId: String(row.promptId),
    promptTitle: String(row.promptTitle),
    promptText: String(row.promptText),
    promptVersion: row.promptVersion as number,
    categoryCode: String(row.categoryCode),
    tags: stringList(row.tags, '引用标签'),
    promptSha256: String(row.promptSha256),
    parameters: row.parameters,
    parametersSha256: String(row.parametersSha256),
    createdAt: timestampField(row.createdAt, '引用 createdAt'),
  }
}

function okBody(response: ApiResponse, status: number): Record<string, unknown> {
  assert.equal(response.status, status)
  const body = recordField(response.body, '响应体')
  assert.equal(body.status, 'ok')
  assertPromptNoLeak(response)
  return body
}

export function categoryOf(response: ApiResponse, status = 200): PromptCategoryView {
  const body = okBody(response, status)
  return parseCategory(body.category)
}

export function promptOf(response: ApiResponse, status = 200): PromptEntryView {
  const body = okBody(response, status)
  return parsePrompt(body.prompt)
}

export function deletionOf(response: ApiResponse): PromptDeletionView {
  const body = okBody(response, 200)
  return parseDeletion(body.prompt)
}

export function referenceOf(response: ApiResponse, status = 200): PromptReferenceView {
  const body = okBody(response, status)
  return parseReference(body.reference)
}

export function listResultOf(response: ApiResponse, status = 200): PromptListResultView {
  const body = okBody(response, status)
  const items = body.items
  assert.ok(Array.isArray(items), 'items 应为数组')
  assert.equal(typeof body.total, 'number')
  assert.equal(typeof body.page, 'number')
  assert.equal(typeof body.pageSize, 'number')
  return {
    items: (items as unknown[]).map(parsePrompt),
    tags: stringList(body.tags, 'tags 筛选'),
    categories: stringList(body.categories, 'categories 筛选'),
    total: body.total as number,
    page: body.page as number,
    pageSize: body.pageSize as number,
  }
}

export async function createCategory(
  ctx: PermissionContext,
  group: PromptRoutes,
  body: Record<string, unknown>,
): Promise<PromptCategoryView> {
  const response = await ctx.client.request(categoriesPath(group), {
    method: 'POST',
    cookie: group.account.cookie,
    body,
  })
  return categoryOf(response, 201)
}

export async function updateCategory(
  ctx: PermissionContext,
  group: PromptRoutes,
  code: string,
  body: Record<string, unknown>,
): Promise<PromptCategoryView> {
  const response = await ctx.client.request(categoryPath(group, code), {
    method: 'PATCH',
    cookie: group.account.cookie,
    body,
  })
  return categoryOf(response)
}

export async function listCategories(
  ctx: PermissionContext,
  group: PromptRoutes,
): Promise<PromptCategoryView[]> {
  const response = await ctx.client.request(categoriesPath(group), {
    cookie: group.account.cookie,
  })
  const body = okBody(response, 200)
  assert.ok(Array.isArray(body.categories))
  return (body.categories as unknown[]).map(parseCategory)
}

export async function syncCategory(
  ctx: PermissionContext,
  group: PromptRoutes,
  code: string,
  body: Record<string, unknown>,
): Promise<{ category: PromptCategoryView; synced: SyncSummaryView }> {
  const response = await ctx.client.request(`${categoryPath(group, code)}/sync`, {
    method: 'POST',
    cookie: group.account.cookie,
    body,
  })
  const parsed = okBody(response, 200)
  const synced = recordField(parsed.synced, '同步摘要')
  return {
    category: parseCategory(parsed.category),
    synced: {
      created: Number(synced.created),
      updated: Number(synced.updated),
      removed: Number(synced.removed),
    },
  }
}

export async function createPrompt(
  ctx: PermissionContext,
  group: PromptRoutes,
  body: Record<string, unknown>,
): Promise<PromptEntryView> {
  const response = await ctx.client.request(promptsPath(group), {
    method: 'POST',
    cookie: group.account.cookie,
    body,
  })
  return promptOf(response, 201)
}

export async function getPrompt(
  ctx: PermissionContext,
  group: PromptRoutes,
  promptId: string,
): Promise<PromptEntryView> {
  const response = await ctx.client.request(promptPath(group, promptId), {
    cookie: group.account.cookie,
  })
  return promptOf(response)
}

export async function updatePrompt(
  ctx: PermissionContext,
  group: PromptRoutes,
  promptId: string,
  body: Record<string, unknown>,
): Promise<PromptEntryView> {
  const response = await ctx.client.request(promptPath(group, promptId), {
    method: 'PATCH',
    cookie: group.account.cookie,
    body,
  })
  return promptOf(response)
}

export async function deletePrompt(
  ctx: PermissionContext,
  group: PromptRoutes,
  promptId: string,
  expectedVersion: number,
): Promise<PromptDeletionView> {
  const response = await ctx.client.request(promptPath(group, promptId), {
    method: 'DELETE',
    cookie: group.account.cookie,
    body: { expectedVersion },
  })
  return deletionOf(response)
}

function listQueryString(query: PromptListQueryInput): string {
  const params = new URLSearchParams()
  if (query.keyword !== undefined) params.set('keyword', query.keyword)
  if (query.category !== undefined) params.set('category', query.category)
  for (const tag of query.tags ?? []) params.append('tags', tag)
  for (const code of query.excludeCategories ?? []) params.append('excludeCategories', code)
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize))
  const text = params.toString()
  return text.length > 0 ? `?${text}` : ''
}

export async function listPrompts(
  ctx: PermissionContext,
  group: PromptRoutes,
  query: PromptListQueryInput = {},
): Promise<PromptListResultView> {
  const response = await ctx.client.request(`${promptsPath(group)}${listQueryString(query)}`, {
    cookie: group.account.cookie,
  })
  return listResultOf(response)
}

export async function createReference(
  ctx: PermissionContext,
  group: PromptRoutes,
  promptId: string,
  parameters: unknown,
): Promise<PromptReferenceView> {
  const response = await ctx.client.request(`${promptPath(group, promptId)}/references`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { parameters },
  })
  return referenceOf(response, 201)
}

export async function readReference(
  ctx: PermissionContext,
  group: PromptRoutes,
  referenceId: string,
): Promise<PromptReferenceView> {
  const response = await ctx.client.request(referencePath(group, referenceId), {
    cookie: group.account.cookie,
  })
  return referenceOf(response)
}

export async function listReferences(
  ctx: PermissionContext,
  group: PromptRoutes,
): Promise<PromptReferenceView[]> {
  const response = await ctx.client.request(referencesPath(group), {
    cookie: group.account.cookie,
  })
  const body = okBody(response, 200)
  assert.ok(Array.isArray(body.references))
  return (body.references as unknown[]).map(parseReference)
}
