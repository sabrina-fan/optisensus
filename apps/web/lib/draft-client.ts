import type {
  DraftAssetOption,
  DraftGrantKind,
  DraftGrantView,
  DraftReconcileResult,
  DraftRenderRequestView,
  DraftSaveInput,
  DraftSummaryView,
  DraftView,
} from './draft-model.ts'
import {
  parseDraftAssets,
  parseDraftDetail,
  parseDraftGrant,
  parseDraftList,
  parseDraftReconcile,
  parseDraftRenderRequest,
} from './draft-parsers.ts'

export type DraftResult<T> = { ok: true; data: T } | { ok: false; message: string; code?: string }

type RequestInput = { method?: 'GET' | 'POST'; body?: unknown }

async function requestRaw(path: string, input: RequestInput): Promise<DraftResult<unknown>> {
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
    if (!response.ok) return failureOf(payload, '草稿请求失败')
    return { ok: true, data: payload }
  } catch {
    return { ok: false, message: '业务服务暂不可用，请稍后重试' }
  }
}

function failureOf(payload: unknown, fallback: string): DraftResult<never> {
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
): Promise<DraftResult<T>> {
  const raw = await requestRaw(path, input)
  if (!raw.ok) return raw
  const parsed = parse(raw.data)
  return parsed === undefined ? { ok: false, message: invalidMessage } : { ok: true, data: parsed }
}

function draftItemPath(base: string, draftId: string): string {
  return `${base}/${encodeURIComponent(draftId)}`
}

export function listDrafts(base: string): Promise<DraftResult<DraftSummaryView[]>> {
  return readParsed(base, {}, parseDraftList, '草稿列表响应异常')
}

export function listDraftAssets(path: string): Promise<DraftResult<DraftAssetOption[]>> {
  return readParsed(path, {}, parseDraftAssets, '项目素材响应异常')
}

export function readDraft(base: string, draftId: string): Promise<DraftResult<DraftView>> {
  return readParsed(draftItemPath(base, draftId), {}, parseDraftDetail, '草稿详情响应异常')
}

export function createDraft(base: string, input: DraftSaveInput): Promise<DraftResult<DraftView>> {
  return readParsed(base, { method: 'POST', body: input }, parseDraftDetail, '创建草稿响应异常')
}

export function saveDraftVersion(
  base: string,
  draftId: string,
  input: DraftSaveInput,
): Promise<DraftResult<DraftView>> {
  return readParsed(
    `${draftItemPath(base, draftId)}/versions`,
    { method: 'POST', body: input },
    parseDraftDetail,
    '保存版本响应异常',
  )
}

export function reconcileDraft(base: string, draftId: string): Promise<DraftResult<DraftReconcileResult>> {
  return readParsed(
    `${draftItemPath(base, draftId)}/reconcile`,
    { method: 'POST', body: {} },
    parseDraftReconcile,
    '补登响应异常',
  )
}

export function reauthorizeDraft(base: string, draftId: string): Promise<DraftResult<DraftView>> {
  return readParsed(
    `${draftItemPath(base, draftId)}/authorization`,
    { method: 'POST', body: {} },
    parseDraftDetail,
    '重新授权响应异常',
  )
}

export function publishDraft(base: string, draftId: string): Promise<DraftResult<DraftView>> {
  return readParsed(
    `${draftItemPath(base, draftId)}/publish`,
    { method: 'POST', body: {} },
    parseDraftDetail,
    '发布草稿响应异常',
  )
}

function renderRequestKey(): string {
  return `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function requestDraftRender(
  base: string,
  draftId: string,
): Promise<DraftResult<DraftRenderRequestView>> {
  return readParsed(
    `${draftItemPath(base, draftId)}/render-requests`,
    { method: 'POST', body: { requestKey: renderRequestKey() } },
    parseDraftRenderRequest,
    '渲染请求响应异常',
  )
}

export async function requestDraftGrant(
  base: string,
  draftId: string,
  kind: DraftGrantKind,
  referenceId: string,
): Promise<DraftResult<DraftGrantView>> {
  const action = kind === 'playback' ? 'playback-grants' : 'download-grants'
  const parsed = await readParsed(
    `${draftItemPath(base, draftId)}/${action}`,
    { method: 'POST', body: { referenceId } },
    parseDraftGrant,
    '短时授权响应异常',
  )
  return parsed.ok ? { ok: true, data: { ...parsed.data, kind } } : parsed
}
