import { refreshDeniedAccess } from './access-refresh.ts'
import type { GalleryLibrary, GalleryTaskPayload, GalleryTemplateView } from './gallery-model.ts'
import {
  parseClipResult,
  parseClips,
  parseEntries,
  parseTaskList,
  parseTaskResult,
  parseTemplate,
  parseTemplates,
} from './gallery-parsers.ts'
import type {
  GalleryClipView,
  GalleryEntryView,
  GalleryTaskSummaryView,
  GalleryTaskView,
} from './gallery-model.ts'

export type GalleryResult<T> = { ok: true; data: T } | { ok: false; message: string; code?: string }

type RequestInput = { method?: 'GET' | 'POST'; body?: unknown }

async function requestRaw(path: string, input: RequestInput): Promise<GalleryResult<unknown>> {
  const hasBody = input.body !== undefined
  try {
    const response = await fetch(path, {
      method: input.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(hasBody ? { body: JSON.stringify(input.body) } : {}),
      cache: 'no-store',
      credentials: 'same-origin',
    })
    const payload: unknown = await response.json().catch(() => undefined)
    if (response.status === 401) {
      window.location.assign('/login')
      return { ok: false, message: '会话已失效' }
    }
    if (input.method === 'POST') refreshDeniedAccess(response, payload)
    if (!response.ok) return failureOf(payload, '图鉴请求失败')
    return { ok: true, data: payload }
  } catch {
    return { ok: false, message: '业务服务暂不可用，请稍后重试' }
  }
}

function failureOf(payload: unknown, fallback: string): GalleryResult<never> {
  const body =
    typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : undefined
  const code = typeof body?.code === 'string' ? body.code : undefined
  const rawMessage = body?.message
  const message =
    typeof rawMessage === 'string' && rawMessage.trim().length > 0 && rawMessage.length <= 200
      ? rawMessage
      : fallback
  return { ok: false, message, ...(code === undefined ? {} : { code }) }
}

async function readParsed<T>(
  path: string,
  input: RequestInput,
  parse: (payload: unknown) => T | undefined,
  invalidMessage: string,
): Promise<GalleryResult<T>> {
  const raw = await requestRaw(path, input)
  if (!raw.ok) return raw
  const parsed = parse(raw.data)
  return parsed === undefined ? { ok: false, message: invalidMessage } : { ok: true, data: parsed }
}

export type EntryQuery = { mode?: 'all' | 'reference' | 'style'; library?: GalleryLibrary | '' }

function entryQueryPath(base: string, query: EntryQuery): string {
  const params = new URLSearchParams()
  if (query.mode && query.mode !== 'all') params.set('mode', query.mode)
  if (query.library) params.set('library', query.library)
  const suffix = params.toString()
  return suffix ? `${base}/entries?${suffix}` : `${base}/entries`
}

export function listGalleryEntries(
  base: string,
  query: EntryQuery = {},
): Promise<GalleryResult<GalleryEntryView[]>> {
  return readParsed(entryQueryPath(base, query), {}, parseEntries, '图鉴条目响应异常')
}

export function listGalleryTemplates(
  base: string,
  includeRetired = true,
): Promise<GalleryResult<GalleryTemplateView[]>> {
  const suffix = includeRetired ? '?includeRetired=true' : ''
  return readParsed(`${base}/templates${suffix}`, {}, parseTemplates, '风格模板响应异常')
}

export function createGalleryTemplate(
  base: string,
  input: { name: string; entryId: string } | { bundleId: string },
): Promise<GalleryResult<GalleryTemplateView>> {
  return readParsed(`${base}/templates`, { method: 'POST', body: input }, parseTemplate, '创建模板响应异常')
}

export function updateGalleryTemplate(
  base: string,
  templateId: string,
  input: { expectedVersion: number; entryId: string },
): Promise<GalleryResult<GalleryTemplateView>> {
  return readParsed(
    `${base}/templates/${encodeURIComponent(templateId)}/update`,
    { method: 'POST', body: input },
    parseTemplate,
    '更新模板响应异常',
  )
}

export function retireGalleryTemplate(
  base: string,
  templateId: string,
  expectedVersion: number,
): Promise<GalleryResult<GalleryTemplateView>> {
  return readParsed(
    `${base}/templates/${encodeURIComponent(templateId)}/retire`,
    { method: 'POST', body: { expectedVersion } },
    parseTemplate,
    '停用模板响应异常',
  )
}

export function listHistoryClips(projectBase: string): Promise<GalleryResult<GalleryClipView[]>> {
  return readParsed(`${projectBase}/history-clips`, {}, parseClips, '历史成片响应异常')
}

export function changeHistoryClip(
  projectBase: string,
  clipId: string,
  action: 'delete' | 'restore',
): Promise<GalleryResult<GalleryClipView>> {
  return readParsed(
    `${projectBase}/history-clips/${encodeURIComponent(clipId)}/${action}`,
    { method: 'POST', body: {} },
    parseClipResult,
    '历史成片状态响应异常',
  )
}

export function listGalleryTasks(projectBase: string): Promise<GalleryResult<GalleryTaskSummaryView[]>> {
  return readParsed(`${projectBase}/tasks`, {}, parseTaskList, '风格任务响应异常')
}

export function createGalleryTask(
  projectBase: string,
  input: GalleryTaskPayload,
): Promise<GalleryResult<GalleryTaskView>> {
  return readParsed(
    `${projectBase}/tasks`,
    { method: 'POST', body: input },
    parseTaskResult,
    '创建任务响应异常',
  )
}

export function readGalleryTask(
  projectBase: string,
  taskId: string,
): Promise<GalleryResult<GalleryTaskView>> {
  return readParsed(
    `${projectBase}/tasks/${encodeURIComponent(taskId)}`,
    {},
    parseTaskResult,
    '风格任务回读响应异常',
  )
}
