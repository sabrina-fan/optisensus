import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import {
  parseErrorEnvelope,
  parseGenerateEnvelope,
  parseLibrariesEnvelope,
  parseModelsEnvelope,
  parseTaskEnvelope,
  parseTasksEnvelope,
} from './narration-parse.ts'
import type {
  JmGenerateResult,
  JmLibraries,
  JmModels,
  JmTask,
  JmTaskSummary,
  NarrationCreatePayload,
  NarrationSegmentInput,
  NarrationUpdatePayload,
} from './narration-types.ts'

class NarrationClientError extends Error {
  override readonly name = 'NarrationClientError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

type Parser<T> = (payload: unknown) => T | undefined

const DEFAULT_REQUEST_TIMEOUT_MS = 15_000
const PACE_CALIBRATION_TIMEOUT_MS = 30_000

export function narrationRequestTimeoutMs(path: string): number {
  return /\/jm\/tasks\/[^/]+\/calibrate$/u.test(path)
    ? PACE_CALIBRATION_TIMEOUT_MS
    : DEFAULT_REQUEST_TIMEOUT_MS
}

function narrationWorkspacePath(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/jm`
}

function narrationModelsPath(workspaceId: string): string {
  return `${narrationWorkspacePath(workspaceId)}/jm/models`
}

function narrationLibrariesPath(workspaceId: string): string {
  return `${narrationWorkspacePath(workspaceId)}/jm/library`
}

function narrationTasksPath(workspaceId: string, projectId: string): string {
  return `${narrationWorkspacePath(workspaceId)}/projects/${encodeURIComponent(projectId)}/jm/tasks`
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

async function request<T>(
  path: string,
  method: string,
  body: unknown,
  parse: Parser<T>,
  invalidMessage: string,
): Promise<T> {
  const { status, payload } = await send(path, method, body)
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

export function fetchNarrationModels(workspaceId: string): Promise<JmModels> {
  return request(
    narrationModelsPath(workspaceId),
    'GET',
    undefined,
    parseModelsEnvelope,
    '授权模型与预算响应异常',
  )
}

export function fetchNarrationLibraries(workspaceId: string): Promise<JmLibraries> {
  return request(
    narrationLibrariesPath(workspaceId),
    'GET',
    undefined,
    parseLibrariesEnvelope,
    '授权素材库响应异常',
  )
}

export function fetchNarrationTasks(workspaceId: string, projectId: string): Promise<JmTaskSummary[]> {
  return request(
    narrationTasksPath(workspaceId, projectId),
    'GET',
    undefined,
    parseTasksEnvelope,
    '口播任务列表响应异常',
  )
}

export function fetchNarrationTask(workspaceId: string, projectId: string, taskId: string): Promise<JmTask> {
  return request(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}`,
    'GET',
    undefined,
    parseTaskEnvelope,
    '口播任务详情响应异常',
  )
}

export function createNarrationTask(
  workspaceId: string,
  projectId: string,
  input: NarrationCreatePayload,
): Promise<JmTask> {
  return request(
    narrationTasksPath(workspaceId, projectId),
    'POST',
    input,
    parseTaskEnvelope,
    '新建口播任务响应异常',
  )
}

export function updateNarrationTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: NarrationUpdatePayload,
): Promise<JmTask> {
  return request(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}`,
    'PUT',
    input,
    parseTaskEnvelope,
    '保存口播任务响应异常',
  )
}

export function applyNarrationLibrary(
  workspaceId: string,
  projectId: string,
  taskId: string,
  libraryId: string,
): Promise<JmTask> {
  return request(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/apply-library`,
    'POST',
    { libraryId },
    parseTaskEnvelope,
    '套用素材库响应异常',
  )
}

export function generateNarrationTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  expectedVersion: number,
): Promise<JmGenerateResult> {
  return request(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/generate`,
    'POST',
    { expectedVersion },
    parseGenerateEnvelope,
    '发起生成响应异常',
  )
}

export function planNarrationTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  expectedVersion: number,
): Promise<JmTask> {
  return request(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/plan`,
    'POST',
    { expectedVersion },
    parseTaskEnvelope,
    '均衡分段响应异常',
  )
}

export function saveNarrationSegments(
  workspaceId: string,
  projectId: string,
  taskId: string,
  expectedVersion: number,
  segments: readonly NarrationSegmentInput[],
): Promise<JmTask> {
  return request(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/segments`,
    'PUT',
    { expectedVersion, segments },
    parseTaskEnvelope,
    '保存分段响应异常',
  )
}

export function calibrateNarrationPace(
  workspaceId: string,
  projectId: string,
  taskId: string,
  expectedVersion: number,
): Promise<JmTask> {
  return request(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/calibrate`,
    'POST',
    { expectedVersion },
    parseTaskEnvelope,
    '语速校准响应异常',
  )
}
