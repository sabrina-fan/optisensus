import { refreshDeniedAccess } from './access-refresh.ts'
import { modelRequest } from './model-money.ts'
import { asRecord, readJsonRecord, safeErrorMessage } from './identity-client.ts'
import {
  parseCapabilitiesEnvelope,
  parseErrorEnvelope,
  parseInvocationEnvelope,
  parseInvocationSubmitEnvelope,
  parseSelectionEnvelope,
  parseSelectionsEnvelope,
  type ModelCapability,
  type ModelInvocation,
  type ModelWorkbenchSelection,
} from './model-settings-model.ts'

class ModelSettingsError extends Error {
  override readonly name = 'ModelSettingsError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

type Parser<T> = (payload: unknown) => T | undefined

export function modelSettingsBase(workspaceId: string, workbench: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${encodeURIComponent(workbench)}/models`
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
    signal: AbortSignal.timeout(15_000),
  }
}

async function send(
  path: string,
  method: string,
  body: unknown,
): Promise<{ response: Response; payload: Record<string, unknown> | undefined }> {
  let response: Response
  try {
    response = await fetch(path, modelRequest(path, requestInit(method, body)))
  } catch {
    throw new ModelSettingsError('MODEL_SETTINGS_UNAVAILABLE', '业务服务暂不可用，请稍后重试', 0)
  }
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    if (method !== 'GET') refreshDeniedAccess(response, payload)
    const parsed = parseErrorEnvelope(payload)
    throw new ModelSettingsError(
      parsed?.code ?? 'MODEL_SETTINGS_REQUEST_FAILED',
      safeErrorMessage(payload, '模型配置请求失败，请稍后重试'),
      response.status,
    )
  }
  return { response, payload }
}

async function request<T>(
  path: string,
  method: string,
  body: unknown,
  parse: Parser<T>,
  invalidMessage: string,
): Promise<T> {
  const { response, payload } = await send(path, method, body)
  const parsed = parse(payload)
  if (parsed === undefined) {
    throw new ModelSettingsError('MODEL_SETTINGS_RESPONSE_INVALID', invalidMessage, response.status)
  }
  return parsed
}

export function fetchModelCapabilities(base: string, purpose?: string): Promise<ModelCapability[]> {
  const search = purpose ? `?purpose=${encodeURIComponent(purpose)}` : ''
  return request(
    `${base}/capabilities${search}`,
    'GET',
    undefined,
    parseCapabilitiesEnvelope,
    '模型能力响应异常',
  )
}

export type SubmitModelInvocationInput = {
  purpose: string
  profileKey: string
  idempotencyKey: string
  parameters: Record<string, unknown>
  input: Record<string, unknown>
}

export function submitModelInvocation(
  base: string,
  input: SubmitModelInvocationInput,
): Promise<{ invocation: ModelInvocation; replayed: boolean }> {
  return request(
    `${base}/invocations`,
    'POST',
    input,
    parseInvocationSubmitEnvelope,
    '模型调用响应异常',
  ) as Promise<{ invocation: ModelInvocation; replayed: boolean }>
}

export function fetchModelInvocation(base: string, invocationId: string): Promise<ModelInvocation> {
  return request(
    `${base}/invocations/${encodeURIComponent(invocationId)}`,
    'GET',
    undefined,
    parseInvocationEnvelope,
    '模型调用查单响应异常',
  )
}

export function fetchModelSelections(base: string): Promise<ModelWorkbenchSelection[]> {
  return request(`${base}/selections`, 'GET', undefined, parseSelectionsEnvelope, '工作台模型选择响应异常')
}

export function saveModelSelection(
  base: string,
  purpose: string,
  input: { profileKey: string; defaultParameters: Record<string, unknown> },
): Promise<ModelWorkbenchSelection> {
  return request(
    `${base}/selections/${encodeURIComponent(purpose)}`,
    'PUT',
    input,
    parseSelectionEnvelope,
    '保存工作台模型选择响应异常',
  )
}

export function resetModelSelection(base: string, purpose: string): Promise<void> {
  return request(
    `${base}/selections/${encodeURIComponent(purpose)}/reset`,
    'POST',
    {},
    (payload) => {
      const result = asRecord(payload)
      return result?.status === 'ok' && result.reset === true && result.purpose === purpose ? true : undefined
    },
    '重置工作台模型选择响应异常',
  ).then(() => undefined)
}

export type IcSystemPrompts = Record<'image' | 'video' | 'text' | 'workflow' | 'workflowAgent', string> & {
  systemSkills?: string
}

function parseIcSystemPrompts(payload: unknown): IcSystemPrompts | undefined {
  const envelope = asRecord(payload)
  const prompts = asRecord(envelope?.systemPrompts)
  if (envelope?.status !== 'ok' || !prompts) return undefined
  return parsePromptFields(prompts)
}

function parsePromptFields(prompts: Record<string, unknown>): IcSystemPrompts | undefined {
  const { image, video, text, workflow, workflowAgent } = prompts
  if (
    typeof image !== 'string' ||
    typeof video !== 'string' ||
    typeof text !== 'string' ||
    typeof workflow !== 'string' ||
    typeof workflowAgent !== 'string'
  )
    return undefined
  const { systemSkills } = prompts
  return {
    image,
    video,
    text,
    workflow,
    workflowAgent,
    ...(typeof systemSkills === 'string' && { systemSkills }),
  }
}

export function fetchIcSystemPrompts(base: string, editSkills = false) {
  return request(
    `${base}/system-prompts` + (editSkills ? '?editSkills=1' : ''),
    'GET',
    undefined,
    parseIcSystemPrompts,
    '系统提示词响应异常',
  )
}

export function saveIcSystemPrompts(base: string, prompts: IcSystemPrompts) {
  return request(`${base}/system-prompts`, 'PUT', prompts, parseIcSystemPrompts, '系统提示词响应异常')
}

export async function fetchSkillOptions(workspaceId: string) {
  const { payload, response } = await send(
    modelSettingsBase(workspaceId, 'ic') + '/system-prompts',
    'GET',
    undefined,
  )
  if (
    payload?.status !== 'ok' ||
    (payload.skillOptions !== undefined && !Array.isArray(payload.skillOptions))
  )
    throw new ModelSettingsError('MODEL_SETTINGS_RESPONSE_INVALID', '系统技能响应异常', response.status)
  return (payload.skillOptions ?? []).flatMap((item: unknown) => {
    const row = asRecord(item)
    return typeof row?.id === 'string' && typeof row.selection === 'string'
      ? [{ id: row.id, selection: row.selection }]
      : []
  })
}
