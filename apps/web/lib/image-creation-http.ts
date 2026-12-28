import { modelRequest } from './model-money.ts'
import { asRecord } from './identity-client.ts'
import { parseImageError } from './image-creation-parse.ts'
import type { ImageCreationError } from './image-creation-types.ts'

export type ImageHttpReply =
  | { ok: true; status: number; payload: Record<string, unknown> }
  | { ok: false; kind: 'rejected' | 'uncertain'; error: ImageCreationError; status?: number }

async function readImagePayload(response: Response): Promise<Record<string, unknown> | undefined> {
  const raw = await response.text().catch(() => '')
  if (raw.length === 0) return undefined
  try {
    return asRecord(JSON.parse(raw))
  } catch {
    return undefined
  }
}

export async function requestImageJson(
  path: string,
  init: RequestInit = {},
  fallbackMessage = '请求失败，请稍后重试',
): Promise<ImageHttpReply> {
  const headers = new Headers(init.headers)
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')
  let response: Response
  try {
    response = await fetch(
      path,
      modelRequest(path, {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: AbortSignal.timeout(30_000),
        ...init,
        headers,
      }),
    )
  } catch {
    return {
      ok: false,
      kind: 'uncertain',
      error: { code: 'IMAGE_NETWORK_ERROR', message: '网络异常，请检查连接后核对或恢复结果' },
    }
  }
  const payload = await readImagePayload(response)
  if (!response.ok) {
    return {
      ok: false,
      kind: 'rejected',
      status: response.status,
      error: parseImageError(payload, 'IMAGE_REQUEST_FAILED', fallbackMessage),
    }
  }
  if (!payload) {
    return {
      ok: false,
      kind: 'uncertain',
      error: { code: 'IMAGE_RESPONSE_INVALID', message: '响应内容不完整，请恢复结果核对，避免重复派发' },
    }
  }
  return { ok: true, status: response.status, payload }
}

export function imageCreationProjectBase(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/projects/${encodeURIComponent(projectId)}`
}

export function imageCreationModelsBase(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/models`
}

export function imageCreationProjectsPath(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/projects`
}
