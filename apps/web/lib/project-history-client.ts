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

export type ProjectHistoryTaskKey = { id: string; kind: 'edit' | 'book'; version: number; updatedAt: string }
export type ProjectHistoryTask = ProjectHistoryTaskKey & {
  closed: boolean
  stage: string
  bookId: string | null
}
const taskFailure = '任务状态无法确认，请刷新后重试。'

function validTaskKey(task: Partial<ProjectHistoryTaskKey>) {
  return (
    (task.kind === 'edit' || task.kind === 'book') &&
    typeof task.id === 'string' &&
    /^[\w-]+$/u.test(task.id) &&
    typeof task.version === 'number' &&
    Number.isSafeInteger(task.version) &&
    task.version > 0 &&
    typeof task.updatedAt === 'string' &&
    Number.isFinite(Date.parse(task.updatedAt))
  )
}
function validTask(value: unknown): value is ProjectHistoryTask {
  if (!value || typeof value !== 'object') return false
  const task = value as Partial<ProjectHistoryTask>
  if (!validTaskKey(task) || typeof task.closed !== 'boolean' || typeof task.stage !== 'string') return false
  return task.kind === 'edit'
    ? task.bookId === null
    : typeof task.bookId === 'string' && task.bookId.length > 0
}

export async function fetchProjectHistoryTasks(
  base: string,
  signal: AbortSignal,
): Promise<ProjectHistoryTask[]> {
  signal.throwIfAborted()
  const data = await requestObject(base + '/tasks', { signal }, taskFailure)
  signal.throwIfAborted()
  if (
    data.status !== 'ok' ||
    !Array.isArray(data.tasks) ||
    data.tasks.length > 20 ||
    !data.tasks.every(validTask)
  )
    throw new ProjectHistoryApiError('PROJECT_HISTORY_RESPONSE_INVALID', taskFailure, 200)
  return data.tasks
}

async function changeTask(
  base: string,
  task: ProjectHistoryTaskKey,
  action: 'close' | 'reopen' | 'delete',
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  if (!validTaskKey(task)) throw new Error(taskFailure)
  const path = base + '/tasks/' + task.kind + '/' + encodeURIComponent(task.id) + '/' + action
  const data = await requestObject(
    path,
    { ...postInit({ confirmed: true, version: task.version, updatedAt: task.updatedAt }), signal },
    taskFailure,
  )
  signal.throwIfAborted()
  if (
    data.status !== 'ok' ||
    typeof data.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(data.updatedAt))
  )
    throw new ProjectHistoryApiError('PROJECT_HISTORY_RESPONSE_INVALID', taskFailure, 200)
  return data.updatedAt
}

export function closeProjectHistoryTask(base: string, task: ProjectHistoryTaskKey, signal: AbortSignal) {
  return changeTask(base, task, 'close', signal)
}
export function reopenProjectHistoryTask(base: string, task: ProjectHistoryTaskKey, signal: AbortSignal) {
  return changeTask(base, task, 'reopen', signal)
}
export function deleteProjectHistoryTask(base: string, task: ProjectHistoryTaskKey, signal: AbortSignal) {
  return changeTask(base, task, 'delete', signal)
}

function textError(reason: unknown): never {
  if (!(reason instanceof ProjectHistoryApiError)) throw reason
  const message =
    reason.status === 410
      ? '此版本未保存正文，不可恢复。'
      : reason.status === 413
        ? '正文超过 120000 字上限，无法展开。'
        : '未找到此版本或当前账号无权查看。'
  throw new ProjectHistoryApiError(reason.code, message, reason.status)
}

const invalid = '全文校验失败，请重新展开。'

async function readPart(path: string, i: number, historyId: string, versionNo: number, signal: AbortSignal) {
  signal.throwIfAborted()
  const data = await requestObject(path + '?part=' + i, { signal }, invalid).catch(textError)
  signal.throwIfAborted()
  if (data.status !== 'ok') throw new Error(invalid)
  if (
    data.historyId !== historyId ||
    data.versionNo !== versionNo ||
    data.part !== i ||
    typeof data.text !== 'string' ||
    data.type !== 'subtitle-srt'
  )
    throw new Error(invalid)
  return { text: data.text, sha256: data.sha256, length: data.length, parts: data.parts }
}
function checkedCount(count: unknown) {
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 4)
    throw new Error(invalid)
  return count
}
export async function fetchProjectHistoryFullText(
  base: string,
  historyId: string,
  versionNo: number,
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted()
  const path = base + '/' + encodeURIComponent(historyId) + '/fulltext/' + versionNo
  let text = ''
  let digest: unknown
  let length: unknown
  let parts = 1
  for (let i = 0; i < parts; i++) {
    const data = await readPart(path, i, historyId, versionNo, signal)
    if (i === 0) {
      digest = data.sha256
      length = data.length
      parts = checkedCount(data.parts)
    }
    if (parts !== data.parts || digest !== data.sha256 || length !== data.length) throw new Error(invalid)
    text += data.text
  }
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  const actual = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
  if (actual !== digest || Array.from(text).length !== length) throw new Error(invalid)
  signal.throwIfAborted()
  return text
}
