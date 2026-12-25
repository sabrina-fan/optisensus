import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import {
  parseProjectHistoryAccessPayload,
  parseProjectHistoryDetailPayload,
  parseProjectHistoryListPayload,
  parseProjectHistoryRecyclePayload,
  parseProjectHistoryReferenceResponse,
  parseProjectHistoryRestorePayload,
} from './project-history-parsers.ts'
import type {
  ProjectHistoryAccess,
  ProjectHistoryDetail,
  ProjectHistoryList,
  ProjectHistoryRecycleOutcome,
  ProjectHistoryReferenceOutcome,
  ProjectHistoryRestoreOutcome,
} from './project-history-types.ts'

export function projectHistoryBasePath(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/history`
}

export type ProjectHistoryListQuery = {
  query?: string
  version?: number | null
  deleted?: boolean
  offset?: number
  limit?: number
}

export type ProjectHistoryAccessInput = {
  purpose?: 'preview' | 'download'
}

class ProjectHistoryApiError extends Error {
  override readonly name = 'ProjectHistoryApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

function postInit(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

async function requestObject(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<JsonRecord> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'PROJECT_HISTORY_REQUEST_FAILED'
    throw new ProjectHistoryApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload)
    throw new ProjectHistoryApiError('PROJECT_HISTORY_RESPONSE_INVALID', fallback, response.status)
  return payload
}

async function parseOrThrow<T>(
  load: Promise<JsonRecord>,
  parse: (payload: unknown) => T | undefined,
  fallback: string,
): Promise<T> {
  const payload = await load
  const parsed = parse(payload)
  if (parsed === undefined) {
    throw new ProjectHistoryApiError('PROJECT_HISTORY_RESPONSE_INVALID', fallback, 200)
  }
  return parsed
}

function listSearchOf(query: ProjectHistoryListQuery): string {
  const params = new URLSearchParams()
  if (query.query && query.query.trim().length > 0) params.set('q', query.query.trim())
  if (query.version !== undefined && query.version !== null) params.set('version', String(query.version))
  if (query.deleted) params.set('deleted', '1')
  if (query.offset !== undefined && query.offset > 0) params.set('offset', String(query.offset))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  const text = params.toString()
  return text.length > 0 ? `?${text}` : ''
}

export function fetchProjectHistoryList(
  base: string,
  query: ProjectHistoryListQuery = {},
): Promise<ProjectHistoryList> {
  return parseOrThrow(
    requestObject(`${base}${listSearchOf(query)}`, undefined, '历史版本加载失败'),
    parseProjectHistoryListPayload,
    '历史版本响应异常',
  )
}

export function fetchProjectHistoryDetail(base: string, historyId: string): Promise<ProjectHistoryDetail> {
  return parseOrThrow(
    requestObject(`${base}/${encodeURIComponent(historyId)}`, undefined, '历史版本详情加载失败'),
    parseProjectHistoryDetailPayload,
    '历史版本响应异常',
  )
}

export function createProjectHistoryAccess(
  base: string,
  historyId: string,
  input: ProjectHistoryAccessInput = {},
): Promise<ProjectHistoryAccess> {
  const body = input.purpose === undefined ? {} : { purpose: input.purpose }
  return parseOrThrow(
    requestObject(`${base}/${encodeURIComponent(historyId)}/access`, postInit(body), '访问链接生成失败'),
    parseProjectHistoryAccessPayload,
    '访问链接响应异常',
  )
}

export function recycleProjectHistory(
  base: string,
  historyId: string,
  confirmed: boolean,
): Promise<ProjectHistoryRecycleOutcome> {
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(historyId)}/recycle`,
      postInit({ confirmed }),
      '移入回收区失败',
    ),
    parseProjectHistoryRecyclePayload,
    '回收区响应异常',
  )
}

export function restoreProjectHistory(
  base: string,
  historyId: string,
): Promise<ProjectHistoryRestoreOutcome> {
  return parseOrThrow(
    requestObject(`${base}/${encodeURIComponent(historyId)}/restore`, postInit({}), '恢复历史版本失败'),
    parseProjectHistoryRestorePayload,
    '恢复响应异常',
  )
}

export function addProjectHistoryReference(
  base: string,
  historyId: string,
  holderId?: string,
): Promise<ProjectHistoryReferenceOutcome> {
  const body = holderId === undefined ? {} : { holderId }
  return parseOrThrow(
    requestObject(`${base}/${encodeURIComponent(historyId)}/references`, postInit(body), '添加参考失败'),
    parseProjectHistoryReferenceResponse,
    '参考响应异常',
  )
}

export function releaseProjectHistoryReference(
  base: string,
  historyId: string,
  referenceId: string,
): Promise<ProjectHistoryReferenceOutcome> {
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(historyId)}/references/${encodeURIComponent(referenceId)}/release`,
      postInit({}),
      '释放参考失败',
    ),
    parseProjectHistoryReferenceResponse,
    '参考响应异常',
  )
}

export function historyErrorText(cause: unknown, fallback: string): string {
  if (cause instanceof ProjectHistoryApiError) return `${cause.message}（${cause.code}）`
  if (cause instanceof Error && cause.message.length > 0) return cause.message
  return fallback
}
