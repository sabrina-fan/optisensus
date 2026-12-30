import { withNarrationAccess } from './narration-access.ts'
import { tailBindingHint } from './jm-generation-remake-parse.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import { parseErrorEnvelope } from './narration-parse.ts'
import { narrationTasksPath } from './narration-client.ts'
import {
  parseGenerationReadEnvelope,
  parseGenerationRefreshEnvelope,
  parseGenerationStopEnvelope,
  parseGenerationSubmitEnvelope,
  parseRemakePreviewEnvelope,
} from './jm-generation-parse.ts'
import type {
  JmGenerationRefreshResult,
  JmGenerationStopResult,
  JmGenerationSubmitResult,
  JmGenerationView,
  JmRemakePreview,
} from './jm-generation-types.ts'

const GENERATION_TIMEOUT_MS = 60_000

class JmGenerationClientError extends Error {
  override readonly name = 'JmGenerationClientError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function jmGenerationErrorInfo(error: unknown): {
  code: string | null
  message: string
  status: number
} {
  if (error instanceof JmGenerationClientError) {
    return { code: error.code, message: error.message, status: error.status }
  }
  if (error instanceof Error && error.message.length > 0) {
    return { code: null, message: error.message, status: 0 }
  }
  return { code: null, message: '请求失败，请稍后重试', status: 0 }
}

type Parser<T> = (payload: unknown) => T | undefined

export function generationConflict(message: string) {
  return new JmGenerationClientError('JM_GENERATION_CONFLICT', message, 409)
}

export function generationRejected(error: unknown): boolean {
  const { status, code } = jmGenerationErrorInfo(error)
  return (
    status >= 400 &&
    status < 500 &&
    status !== 408 &&
    code !== null &&
    code !== 'JM_GENERATION_CONFLICT' &&
    code !== 'JM_GENERATION_REQUEST_FAILED'
  )
}

export function jmGenerationPath(workspaceId: string, projectId: string, taskId: string): string {
  return `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/generation`
}

export function jmRemakePreviewPath(
  workspaceId: string,
  projectId: string,
  taskId: string,
  segmentIndex: number,
): string {
  return `${jmGenerationPath(workspaceId, projectId, taskId)}/remake-preview?segmentIndex=${segmentIndex}`
}

export function jmRemakePath(workspaceId: string, projectId: string, taskId: string): string {
  return `${jmGenerationPath(workspaceId, projectId, taskId)}/remake`
}

function requestInit(method: string, body: unknown): RequestInit {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS),
  }
}

async function send(
  path: string,
  method: string,
  body: unknown,
): Promise<{ status: number; payload: JsonRecord | undefined }> {
  let response: Response
  try {
    response = await fetch(path, requestInit(method, body))
  } catch {
    throw new JmGenerationClientError('JM_GENERATION_UNAVAILABLE', '业务服务暂不可用，请稍后重试', 0)
  }
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const parsed = parseErrorEnvelope(payload)
    throw new JmGenerationClientError(
      parsed?.code ?? 'JM_GENERATION_REQUEST_FAILED',
      tailBindingHint(parsed?.code, safeErrorMessage(payload, '生成编排请求失败，请稍后重试')),
      response.status,
    )
  }
  return { status: response.status, payload }
}

async function request<T>(
  path: string,
  method: string,
  body: unknown,
  parse: Parser<T>,
  invalidMessage: string,
): Promise<T> {
  const { status, payload } = await withNarrationAccess(path, method, () => send(path, method, body))
  const parsed = parse(payload)
  if (parsed === undefined) {
    throw new JmGenerationClientError('JM_GENERATION_RESPONSE_INVALID', invalidMessage, status)
  }
  return parsed
}

export function fetchJmGeneration(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<JmGenerationView> {
  return request(
    jmGenerationPath(workspaceId, projectId, taskId),
    'GET',
    undefined,
    parseGenerationReadEnvelope,
    '生成编排状态响应异常',
  )
}

export type GenerationSubmitInput = {
  expectedPriceVersion?: string
  segmentIndex: number
  expectedVersion: number
  idempotencyKey: string
}

export function submitJmGeneration(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: GenerationSubmitInput,
): Promise<JmGenerationSubmitResult> {
  return request(
    `${jmGenerationPath(workspaceId, projectId, taskId)}/submit`,
    'POST',
    input,
    parseGenerationSubmitEnvelope,
    '提交生成响应异常',
  )
}

export function replaceJmGeneration(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: GenerationSubmitInput,
): Promise<JmGenerationSubmitResult> {
  return request(
    `${jmGenerationPath(workspaceId, projectId, taskId)}/replace`,
    'POST',
    input,
    parseGenerationSubmitEnvelope,
    '单段替换响应异常',
  )
}

export function refreshJmGeneration(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: { attemptId?: string; expectedVersion?: number },
): Promise<JmGenerationRefreshResult> {
  const body: Record<string, unknown> = {}
  if (input.attemptId !== undefined) body.attemptId = input.attemptId
  if (input.expectedVersion !== undefined) body.expectedVersion = input.expectedVersion
  return request(
    `${jmGenerationPath(workspaceId, projectId, taskId)}/refresh`,
    'POST',
    body,
    parseGenerationRefreshEnvelope,
    '查单响应异常',
  )
}

export function stopJmGeneration(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: { reason?: string; expectedVersion?: number },
): Promise<JmGenerationStopResult> {
  const body: Record<string, unknown> = {}
  if (input.reason !== undefined && input.reason.trim().length > 0) body.reason = input.reason.trim()
  if (input.expectedVersion !== undefined) body.expectedVersion = input.expectedVersion
  return request(
    `${jmGenerationPath(workspaceId, projectId, taskId)}/stop`,
    'POST',
    body,
    parseGenerationStopEnvelope,
    '停止生成响应异常',
  )
}

export function fetchJmRemakePreview(
  workspaceId: string,
  projectId: string,
  taskId: string,
  segmentIndex: number,
): Promise<JmRemakePreview> {
  return request(
    jmRemakePreviewPath(workspaceId, projectId, taskId, segmentIndex),
    'GET',
    undefined,
    parseRemakePreviewEnvelope,
    '单段重做预览响应异常',
  )
}

export type GenerationRemakeInput = GenerationSubmitInput & {
  previewSignature: string
}

export function remakeJmGeneration(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: GenerationRemakeInput,
): Promise<JmGenerationSubmitResult> {
  return request(
    jmRemakePath(workspaceId, projectId, taskId),
    'POST',
    input,
    parseGenerationSubmitEnvelope,
    '单段重做响应异常',
  )
}
