import { asRecord, readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'

export type PromptCategoryView = {
  id: string
  code: string
  name: string
  description: string
  sourceKind: 'custom' | 'external' | 'system'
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

export type PromptListResult = {
  items: PromptEntryView[]
  tags: string[]
  categories: string[]
  total: number
  page: number
  pageSize: number
}

export type PromptEntryInput = {
  categoryCode: string
  title: string
  promptText: string
  tags: string[]
}

export type PromptEntryUpdateInput = {
  expectedVersion: number
  title: string
  promptText: string
  tags: string[]
  categoryCode: string
}

export class PromptLibraryError extends Error {
  readonly code: string
  readonly status: number

  constructor(message: string, code: string, status: number) {
    super(message)
    this.name = 'PromptLibraryError'
    this.code = code
    this.status = status
  }
}

function basePath(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/prompts`
}

async function requestPrompt<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown },
  fallback: string,
  extract: (payload: JsonRecord) => T,
): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      credentials: 'same-origin',
      cache: 'no-store',
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    })
  } catch {
    throw new PromptLibraryError('提示词库服务暂不可用，请稍后重试', 'PROMPT_NETWORK_ERROR', 0)
  }
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'PROMPT_REQUEST_FAILED'
    throw new PromptLibraryError(safeErrorMessage(payload, fallback), code, response.status)
  }
  if (!payload || payload.status !== 'ok') {
    throw new PromptLibraryError('提示词库响应异常', 'PROMPT_RESPONSE_INVALID', response.status)
  }
  return extract(payload)
}

function requiredField(payload: JsonRecord, key: string): unknown {
  const value = payload[key]
  if (value === undefined) {
    throw new PromptLibraryError('提示词库响应异常', 'PROMPT_RESPONSE_INVALID', 502)
  }
  return value
}

export async function listPromptCategories(workspaceId: string): Promise<PromptCategoryView[]> {
  return requestPrompt(
    `${basePath(workspaceId)}/categories`,
    { method: 'GET' },
    '读取提示词分类失败',
    (payload) => {
      const categories = requiredField(payload, 'categories')
      if (!Array.isArray(categories)) {
        throw new PromptLibraryError('提示词库响应异常', 'PROMPT_RESPONSE_INVALID', 502)
      }
      return categories as PromptCategoryView[]
    },
  )
}

export async function createPromptCategory(
  workspaceId: string,
  input: { code: string; name: string; sourceKind?: 'system' },
): Promise<PromptCategoryView> {
  return requestPrompt(
    `${basePath(workspaceId)}/categories`,
    { method: 'POST', body: input },
    '创建提示词分类失败',
    (payload) => requiredField(payload, 'category') as PromptCategoryView,
  )
}

export async function updatePromptCategory(
  workspaceId: string,
  code: string,
  input: { expectedVersion: number; enabled?: boolean; name?: string },
): Promise<PromptCategoryView> {
  return requestPrompt(
    `${basePath(workspaceId)}/categories/${encodeURIComponent(code)}/update`,
    { method: 'POST', body: input },
    '更新提示词分类失败',
    (payload) => requiredField(payload, 'category') as PromptCategoryView,
  )
}

export type PromptListQuery = {
  keyword?: string
  category?: string
  tags?: readonly string[]
  page?: number
  pageSize?: number
}

export async function listPromptEntries(
  workspaceId: string,
  query: PromptListQuery,
): Promise<PromptListResult> {
  const params = new URLSearchParams()
  if (query.keyword) params.set('keyword', query.keyword)
  if (query.category) params.set('category', query.category)
  for (const tag of query.tags ?? []) params.append('tags', tag)
  params.set('page', String(query.page ?? 1))
  params.set('pageSize', String(query.pageSize ?? 20))
  return requestPrompt(
    `${basePath(workspaceId)}?${params.toString()}`,
    { method: 'GET' },
    '读取提示词失败',
    (payload) => ({
      items: requiredField(payload, 'items') as PromptEntryView[],
      tags: requiredField(payload, 'tags') as string[],
      categories: requiredField(payload, 'categories') as string[],
      total: Number(requiredField(payload, 'total')),
      page: Number(requiredField(payload, 'page')),
      pageSize: Number(requiredField(payload, 'pageSize')),
    }),
  )
}

export async function createPromptEntry(
  workspaceId: string,
  input: PromptEntryInput,
): Promise<PromptEntryView> {
  return requestPrompt(
    basePath(workspaceId),
    { method: 'POST', body: input },
    '创建提示词失败',
    (payload) => requiredField(payload, 'prompt') as PromptEntryView,
  )
}

export async function updatePromptEntry(
  workspaceId: string,
  promptId: string,
  input: PromptEntryUpdateInput,
): Promise<PromptEntryView> {
  return requestPrompt(
    `${basePath(workspaceId)}/${encodeURIComponent(promptId)}/update`,
    { method: 'POST', body: input },
    '更新提示词失败',
    (payload) => requiredField(payload, 'prompt') as PromptEntryView,
  )
}

export async function deletePromptEntry(
  workspaceId: string,
  promptId: string,
  expectedVersion: number,
): Promise<{ id: string; version: number }> {
  return requestPrompt(
    `${basePath(workspaceId)}/${encodeURIComponent(promptId)}/delete`,
    { method: 'POST', body: { expectedVersion } },
    '删除提示词失败',
    (payload) => {
      const prompt = asRecord(requiredField(payload, 'prompt'))
      if (!prompt) throw new PromptLibraryError('提示词库响应异常', 'PROMPT_RESPONSE_INVALID', 502)
      return { id: String(prompt.id), version: Number(prompt.version) }
    },
  )
}

export async function createPromptReference(
  workspaceId: string,
  promptId: string,
  parameters: Record<string, unknown>,
): Promise<PromptReferenceView> {
  return requestPrompt(
    `${basePath(workspaceId)}/${encodeURIComponent(promptId)}/references`,
    { method: 'POST', body: { parameters } },
    '保存生成引用快照失败',
    (payload) => requiredField(payload, 'reference') as PromptReferenceView,
  )
}

export async function listPromptReferences(workspaceId: string): Promise<PromptReferenceView[]> {
  return requestPrompt(
    `${basePath(workspaceId)}/references`,
    { method: 'GET' },
    '读取生成引用快照失败',
    (payload) => {
      const references = requiredField(payload, 'references')
      if (!Array.isArray(references)) {
        throw new PromptLibraryError('提示词库响应异常', 'PROMPT_RESPONSE_INVALID', 502)
      }
      return references as PromptReferenceView[]
    },
  )
}

export async function readPromptReference(
  workspaceId: string,
  referenceId: string,
): Promise<PromptReferenceView> {
  return requestPrompt(
    `${basePath(workspaceId)}/references/${encodeURIComponent(referenceId)}`,
    { method: 'GET' },
    '读回生成引用快照失败',
    (payload) => requiredField(payload, 'reference') as PromptReferenceView,
  )
}
