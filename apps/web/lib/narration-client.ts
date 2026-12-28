import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import {
  parseErrorEnvelope,
  parseGenerateEnvelope,
  parseLibrariesEnvelope,
  parseModelsEnvelope,
  parseTask,
  parseTaskEnvelope,
  parseTasksEnvelope,
} from './narration-parse.ts'
import { parseTaskBudgetEnvelope } from './narration-budget-parse.ts'
import {
  parseFirstSegmentCompleteEnvelope,
  parseFirstSegmentUploadEnvelope,
  parsePromptsEnvelope,
  parseReadGrantEnvelope,
  parseTailFrameResultEnvelope,
} from './narration-prompt-parse.ts'
import type { JmTaskBudgetMutationResult } from './narration-budget-types.ts'
import type {
  JmFirstSegmentCompleteResult,
  JmFirstSegmentUpload,
  JmGenerateResult,
  JmLibraries,
  JmModels,
  JmReadGrant,
  JmShootingMode,
  JmTailFrameResult,
  JmTask,
  JmTaskPrompts,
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

function narrationModelsPath(workspaceId: string): string {
  return `${narrationWorkspacePath(workspaceId)}/jm/models`
}

function narrationLibrariesPath(workspaceId: string): string {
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
  return requestNarration(
    narrationModelsPath(workspaceId),
    'GET',
    undefined,
    parseModelsEnvelope,
    '授权模型与预算响应异常',
  )
}

export function fetchNarrationLibraries(workspaceId: string): Promise<JmLibraries> {
  return requestNarration(
    narrationLibrariesPath(workspaceId),
    'GET',
    undefined,
    parseLibrariesEnvelope,
    '授权素材库响应异常',
  )
}

export function fetchNarrationTasks(workspaceId: string, projectId: string): Promise<JmTaskSummary[]> {
  return requestNarration(
    narrationTasksPath(workspaceId, projectId),
    'GET',
    undefined,
    parseTasksEnvelope,
    '口播任务列表响应异常',
  )
}

export function fetchNarrationTask(workspaceId: string, projectId: string, taskId: string): Promise<JmTask> {
  return requestNarration(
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
  return requestNarration(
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
  return requestNarration(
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
  return requestNarration(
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
  return requestNarration(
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
  const url = `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/plan`
  return requestNarration(url, 'POST', { expectedVersion }, parseTaskEnvelope, '均衡分段响应异常')
}

export function saveNarrationSegments(
  workspaceId: string,
  projectId: string,
  taskId: string,
  expectedVersion: number,
  segments: readonly NarrationSegmentInput[],
): Promise<JmTask> {
  return requestNarration(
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
  mode: 'measure' | 'apply' = 'apply',
): Promise<JmTask> {
  const path = mode === 'measure' ? 'pace-measurements' : 'calibrate'
  const url = `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/${path}`
  return requestNarration(url, 'POST', { expectedVersion }, parseTaskEnvelope, '语速校准响应异常')
}

export function fetchNarrationPrompts(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<JmTaskPrompts> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/prompts`,
    'GET',
    undefined,
    (payload) => parsePromptsEnvelope(payload, parseTask),
    '逐段提示词响应异常',
  )
}

export function saveNarrationPrompts(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: {
    expectedVersion: number
    shooting_mode?: JmShootingMode
    wardrobe?: string
    edits: { index: number; text: string }[]
  },
): Promise<JmTaskPrompts> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/prompts`,
    'PUT',
    input,
    (payload) => parsePromptsEnvelope(payload, parseTask),
    '保存提示词响应异常',
  ).catch((error: unknown) => {
    if (!(error instanceof NarrationClientError)) throw error
    const { code, status } = error
    if (status === 0 || status >= 500 || code === 'NARRATION_RESPONSE_INVALID') {
      const message = '提示词保存结果未确认，请重新打开原任务核对版本和内容，避免重复提交。'
      throw new NarrationClientError(code, message, status)
    }
    throw error
  })
}

export function createFirstSegmentUpload(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: { fileName: string; contentType: string; byteSize: number },
): Promise<JmFirstSegmentUpload> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/first-segment/uploads`,
    'POST',
    input,
    parseFirstSegmentUploadEnvelope,
    '创建首段上传会话响应异常',
  )
}

export function completeFirstSegmentUpload(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: { expectedVersion: number; sha256: string } & ({ uploadId: string } | { segmentVersionId: string }),
): Promise<JmFirstSegmentCompleteResult> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/first-segment/complete`,
    'POST',
    input,
    (payload) => parseFirstSegmentCompleteEnvelope(payload, parseTask),
    '绑定首段视频响应异常',
  )
}

export function extractNarrationTailFrame(
  workspaceId: string,
  projectId: string,
  taskId: string,
  expectedVersion: number,
): Promise<JmTailFrameResult> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/tail-frame`,
    'POST',
    { expectedVersion },
    (payload) => parseTailFrameResultEnvelope(payload, parseTask),
    '提取首段尾帧响应异常',
  )
}

export function fetchTailFrameReadGrant(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<JmReadGrant> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/tail-frame/read-grant`,
    'POST',
    { purpose: 'preview' },
    parseReadGrantEnvelope,
    '尾帧预览授权响应异常',
  )
}

export function fetchNarrationBudget(
  workspaceId: string,
  projectId: string,
  taskId: string,
): Promise<JmTaskBudgetMutationResult> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/budget`,
    'GET',
    undefined,
    (payload) => parseTaskBudgetEnvelope(payload, parseTask),
    '费用估算与预算响应异常',
  )
}

export function updateNarrationBudgetCap(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: { expectedVersion: number } & import('./jm-cny.ts').BudgetInput,
): Promise<JmTaskBudgetMutationResult> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/budget`,
    'PUT',
    input,
    (payload) => parseTaskBudgetEnvelope(payload, parseTask),
    '更新任务预算响应异常',
  )
}

export function reserveNarrationSegmentBudget(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: { segmentIndex: number; idempotencyKey: string; expectedQuoteSignature?: string },
): Promise<JmTaskBudgetMutationResult> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/budget/reserve`,
    'POST',
    input,
    (payload) => parseTaskBudgetEnvelope(payload, parseTask),
    '预留分段额度响应异常',
  )
}

export function releaseNarrationSegmentBudget(
  workspaceId: string,
  projectId: string,
  taskId: string,
  requestId: string,
  input: { reason: string; kind?: 'released' | 'cancelled'; confirmedNotCharged?: boolean },
): Promise<JmTaskBudgetMutationResult> {
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/budget/requests/${encodeURIComponent(requestId)}/release`,
    'POST',
    input,
    (payload) => parseTaskBudgetEnvelope(payload, parseTask),
    '释放分段额度响应异常',
  )
}
