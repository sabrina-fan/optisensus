import { withNarrationAccess } from './narration-access.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import { parseErrorEnvelope } from './model-settings-envelopes.ts'
import {
  parseFinalComposeEnvelope,
  parseFinalCompositionsEnvelope,
  parseFinalReadGrantEnvelope,
} from './jm-final-parse.ts'
import type { JmFinalComposeInput, JmFinalComposeResult, JmFinalCompositionsState } from './jm-final-types.ts'

class JmFinalClientError extends Error {
  override readonly name = 'JmFinalClientError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function finalErrorInfo(error: unknown): { code: string | null; message: string } {
  if (error instanceof JmFinalClientError) return { code: error.code, message: error.message }
  if (error instanceof Error && error.message.length > 0) return { code: null, message: error.message }
  return { code: null, message: '请求失败，请稍后重试' }
}

type Parser<T> = (payload: unknown) => T | undefined

function taskBase(workspaceId: string, projectId: string, taskId: string): string {
  const workspace = `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/jm`
  const project = `${workspace}/projects/${encodeURIComponent(projectId)}`
  return `${project}/jm/tasks/${encodeURIComponent(taskId)}`
}

function requestInit(method: string, body?: unknown): RequestInit {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(120_000),
  }
}

interface RequestOptions<T> {
  path: string
  method: string
  body?: unknown
  parse: Parser<T>
  fallback: string
  invalidMessage: string
}

async function send(options: RequestOptions<unknown>) {
  let response: Response
  try {
    response = await fetch(options.path, requestInit(options.method, options.body))
  } catch {
    throw new JmFinalClientError('JM_FINAL_COMPOSITION_UNAVAILABLE', '业务服务暂不可用，请稍后重试', 0)
  }
  const payload: JsonRecord | undefined = await readJsonRecord(response)
  if (!response.ok) throw requestFailure(payload, response.status, options.fallback)
  return { status: response.status, payload }
}

async function request<T>(options: RequestOptions<T>): Promise<T> {
  const { status, payload } = await withNarrationAccess(options.path, options.method, () => send(options))
  const parsed = options.parse(payload)
  if (parsed === undefined) {
    throw new JmFinalClientError('JM_FINAL_COMPOSITION_RESPONSE_INVALID', options.invalidMessage, status)
  }
  return parsed
}

function requestFailure(
  payload: JsonRecord | undefined,
  status: number,
  fallback: string,
): JmFinalClientError {
  const parsed = parseErrorEnvelope(payload)
  return new JmFinalClientError(
    parsed?.code ?? 'JM_FINAL_COMPOSITION_REQUEST_FAILED',
    safeErrorMessage(payload, fallback),
    status,
  )
}

export function fetchFinalCompositions(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<JmFinalCompositionsState> {
  return request({
    path: `${taskBase(workspaceId, projectId, taskId)}/final-compositions`,
    method: 'GET',
    parse: parseFinalCompositionsEnvelope,
    fallback: '成片状态加载失败，请稍后重试',
    invalidMessage: '成片状态响应异常',
  })
}

export function composeFinalVersion(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: JmFinalComposeInput,
): Promise<JmFinalComposeResult> {
  return request({
    path: `${taskBase(workspaceId, projectId, taskId)}/final-compositions`,
    method: 'POST',
    body: input,
    parse: parseFinalComposeEnvelope,
    fallback: '成片合成失败，请稍后重试',
    invalidMessage: '成片合成响应异常',
  })
}

export function issueFinalCompositionReadGrant(
  workspaceId: string,
  projectId: string,
  taskId: string,
  compositionId: string,
  purpose: 'preview' | 'transfer',
): Promise<{ url: string; versionId: string; purpose: string }> {
  return request({
    path: `${taskBase(workspaceId, projectId, taskId)}/final-compositions/${encodeURIComponent(compositionId)}/read-grants`,
    method: 'POST',
    body: { purpose },
    parse: (payload) => parseFinalReadGrantEnvelope(payload, purpose),
    fallback: '成片读取授权失败，请稍后重试',
    invalidMessage: '成片读取授权响应异常',
  })
}
