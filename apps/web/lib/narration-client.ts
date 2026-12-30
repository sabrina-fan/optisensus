import { NarrationClientError } from './narration-access.ts'
import {
  narrationLibrariesPath,
  narrationModelsPath,
  narrationTasksPath,
  requestNarration,
} from './narration-request.ts'
import {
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

export {
  errorMessageOf,
  narrationProjectPath,
  narrationRequestTimeoutMs,
  narrationTasksPath,
  requestNarration,
  type Parser,
} from './narration-request.ts'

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
  input: NarrationCreatePayload & { idempotencyKey?: string },
): Promise<JmTask> {
  return requestNarration(
    narrationTasksPath(workspaceId, projectId),
    'POST',
    input,
    (payload) => {
      const task = parseTaskEnvelope(payload)
      return task?.projectId === projectId ? task : undefined
    },
    '新建口播任务响应异常',
  )
}

export function updateNarrationTask(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: NarrationUpdatePayload,
): Promise<JmTask> {
  const payload = { ...input }
  if ('idempotencyKey' in payload) delete payload.idempotencyKey
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}`,
    'PUT',
    payload,
    parseTaskEnvelope,
    '保存口播任务响应异常',
  )
}

export async function applyNarrationLibrary(
  workspaceId: string,
  projectId: string,
  taskId: string,
  libraryId: string,
  expectedVersion: number,
): Promise<JmTask> {
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw new NarrationClientError('JM_TASK_VERSION_INVALID', '任务版本无效，请刷新任务后重试', 0)
  }
  return requestNarration(
    `${narrationTasksPath(workspaceId, projectId)}/${encodeURIComponent(taskId)}/apply-library`,
    'POST',
    { libraryId, expectedVersion },
    parseTaskEnvelope,
    '套用素材库响应异常',
  ).catch((error: unknown) => {
    if (error instanceof NarrationClientError && error.status === 409) {
      throw new NarrationClientError(error.code, '套用素材库发生冲突，请刷新任务后重试', error.status)
    }
    throw error
  })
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
