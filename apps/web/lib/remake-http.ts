import { readSession } from './workspace-client.ts'
import type { RemakeFailure } from './remake-types.ts'
import { asRecord, text } from './remake-values.ts'

export type FetchReply =
  | { ok: true; status: number; payload: Record<string, unknown> }
  | { ok: false; error: RemakeFailure }

function redirectForFailure(failure: RemakeFailure): void {
  if (typeof window === 'undefined') return
  if (failure.status === 401) {
    window.location.assign('/login')
    return
  }
  if (failure.status === 403 && failure.code === 'PASSWORD_CHANGE_REQUIRED') {
    window.location.assign('/change-password')
  }
}

function failureOf(
  status: number,
  payload: Record<string, unknown> | undefined,
  fallbackMessage = '视频复刻请求失败，请稍后重试',
): RemakeFailure {
  const failure: RemakeFailure = {
    status,
    code: text(payload?.code) ?? 'REMAKE_REQUEST_FAILED',
    message: text(payload?.message) ?? fallbackMessage,
  }
  const reason = text(payload?.reason)
  if (reason !== undefined) failure.reason = reason
  redirectForFailure(failure)
  return failure
}

async function readPayload(response: Response): Promise<Record<string, unknown> | undefined> {
  const raw = await response.text().catch(() => '')
  if (raw.length === 0) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    return asRecord(parsed)
  } catch {
    return undefined
  }
}

function networkFailure(): { ok: false; error: RemakeFailure } {
  return {
    ok: false,
    error: { status: 0, code: 'REMAKE_NETWORK_ERROR', message: '网络异常，请稍后重试' },
  }
}

export function invalidResponse(status: number): { ok: false; error: RemakeFailure } {
  return {
    ok: false,
    error: {
      status,
      code: 'REMAKE_RESPONSE_INVALID',
      message: '视频复刻响应异常，请稍后重试',
    },
  }
}

export async function requestJson(path: string, init: RequestInit = {}): Promise<FetchReply> {
  const headers = new Headers(init.headers)
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')
  let response: Response
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      headers,
    })
  } catch {
    return networkFailure()
  }
  const payload = await readPayload(response)
  if (!response.ok) return { ok: false, error: failureOf(response.status, payload) }
  if (!payload) return invalidResponse(response.status)
  return { ok: true, status: response.status, payload }
}

async function remakeSessionUser() {
  const session = await readSession().catch(() => undefined)
  if (!session) return
  const payload = await readPayload(session)
  if (!session.ok) {
    failureOf(session.status, payload)
    return
  }
  return payload?.status === 'ok' ? asRecord(payload.user) : undefined
}

export async function readRemakeActor() {
  const id = (await remakeSessionUser())?.id
  if (typeof id !== 'string' || !id.trim()) throw new Error('无法确认当前账号，请刷新后重试。')
  return id
}

export function remakeBase(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/projects/${encodeURIComponent(projectId)}/remake-references`
}

export function projectsPath(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/projects`
}

export function assetsBasePath(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/projects/${encodeURIComponent(projectId)}/assets`
}
