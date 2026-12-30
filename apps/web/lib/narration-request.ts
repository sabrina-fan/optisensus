import { NarrationClientError, withNarrationAccess } from './narration-access.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import { parseErrorEnvelope } from './narration-parse.ts'

export type Parser<T> = (payload: unknown) => T | undefined

const DEFAULT_REQUEST_TIMEOUT_MS = 15_000
const PACE_CALIBRATION_TIMEOUT_MS = 30_000

export function narrationRequestTimeoutMs(path: string): number {
  return /\/jm\/tasks\/[^/]+\/(?:calibrate|pace-measurements|tail-frame|first-segment\/complete|copy-appearance|wardrobe\/extract|references\/[^/]+\/attach|references\/[^/]+\/uploads\/[^/]+\/complete)$/u.test(
    path,
  )
    ? PACE_CALIBRATION_TIMEOUT_MS
    : DEFAULT_REQUEST_TIMEOUT_MS
}

function narrationWorkspacePath(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/jm`
}

export function narrationModelsPath(workspaceId: string): string {
  return `${narrationWorkspacePath(workspaceId)}/jm/models`
}

export function narrationLibrariesPath(workspaceId: string): string {
  return `${narrationWorkspacePath(workspaceId)}/jm/library`
}

export function narrationProjectPath(workspaceId: string, projectId: string): string {
  return `${narrationWorkspacePath(workspaceId)}/projects/${encodeURIComponent(projectId)}/jm`
}

export function narrationTasksPath(workspaceId: string, projectId: string): string {
  return `${narrationProjectPath(workspaceId, projectId)}/tasks`
}

function requestInit(method: string, body: unknown, timeoutMs: number): RequestInit {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(timeoutMs),
  }
}

async function send(
  path: string,
  method: string,
  body: unknown,
): Promise<{ status: number; payload: JsonRecord | undefined }> {
  let response: Response
  try {
    response = await fetch(path, requestInit(method, body, narrationRequestTimeoutMs(path)))
  } catch {
    throw new NarrationClientError('NARRATION_UNAVAILABLE', '业务服务暂不可用，请稍后重试', 0)
  }
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const parsed = parseErrorEnvelope(payload)
    throw new NarrationClientError(
      parsed?.code ?? 'NARRATION_REQUEST_FAILED',
      safeErrorMessage(payload, '口播任务请求失败，请稍后重试'),
      response.status,
    )
  }
  return { status: response.status, payload }
}

export async function requestNarration<T>(
  path: string,
  method: string,
  body: unknown,
  parse: Parser<T>,
  invalidMessage: string,
): Promise<T> {
  const { status, payload } = await withNarrationAccess(path, method, () => send(path, method, body))
  const parsed = parse(payload)
  if (parsed === undefined) {
    throw new NarrationClientError('NARRATION_RESPONSE_INVALID', invalidMessage, status)
  }
  return parsed
}

export function errorMessageOf(error: unknown): string {
  if (error instanceof NarrationClientError) return error.message
  if (error instanceof Error && error.message.length > 0) return error.message
  return '请求失败，请稍后重试'
}
