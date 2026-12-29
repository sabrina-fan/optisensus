import { mediaGrant } from './media-tools.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { parseCanvas } from '../../../lib/canvas-archive-wire.ts'
import { listCanvases, openCanvas } from '../../../lib/canvas-archive-client.ts'
import { fetchModelCapabilities, modelSettingsBase } from '../../../lib/model-settings-client.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import {
  parseAudit,
  parseChangeDetail,
  parseChangeRecord,
  parseGrant,
  parseList,
  parseRunResponse,
  type AssistantParser,
} from './assistant-parsers.ts'
import {
  syntheticCanvasDocument,
  type AssistantAudit,
  type AssistantChange,
  type AssistantChangeDetail,
  type AssistantGrant,
  type TurnScope,
  type AssistantResult,
  type AssistantRunResponse,
} from './assistant-types.ts'

type JsonRecord = Record<string, unknown>

const IDENTIFIER = /^[A-Za-z0-9._:-]{1,128}$/u

function failure(status: number, code: string, message: string): AssistantResult<never> {
  return { ok: false, error: { status, code, message } }
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function requestInit(method: string, body: unknown, signal?: AbortSignal): RequestInit {
  const hasBody = body !== undefined
  const timeout = AbortSignal.timeout(70_000)
  return {
    method,
    headers: {
      Accept: 'application/json',
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(hasBody ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store',
    credentials: 'same-origin',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }
}

function responseFailure(response: Response, record: JsonRecord | undefined): AssistantResult<never> {
  const code = text(record?.code) ?? 'ASSISTANT_REQUEST_FAILED'
  const message = text(record?.message) ?? '画布助手请求失败，请稍后重试'
  return failure(response.status, code, message)
}

async function send<T>(
  path: string,
  method: string,
  body: unknown,
  pick: AssistantParser<T>,
  signal?: AbortSignal,
): Promise<AssistantResult<T>> {
  let response: Response
  try {
    response = await fetch(path, requestInit(method, body, signal))
  } catch {
    return failure(0, 'ASSISTANT_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
  const payload: unknown = await response.json().catch(() => undefined)
  const record = asRecord(payload)
  if (
    !response.ok ||
    !record ||
    (record.status !== 'ok' &&
      !(response.status === 202 && record.status === 'pending' && path.endsWith('/media/confirm')))
  )
    return responseFailure(response, record)
  const value = pick(record)
  if (value === undefined) {
    return failure(response.status, 'ASSISTANT_RESPONSE_INVALID', '画布助手响应异常，请稍后重试')
  }
  return { ok: true, value }
}

function canvasRoot(workspaceId: string): string {
  return `/api/ic/canvas/${encodeURIComponent(workspaceId)}/canvases`
}

export function assistantPath(workspaceId: string, canvasId: string, suffix: string): string {
  return `${canvasRoot(workspaceId)}/${encodeURIComponent(canvasId)}/assistant${suffix}`
}

export async function loadCanvasList(
  workspaceId: string,
): Promise<AssistantResult<CanvasProjectSummaryLite[]>> {
  const listed = await listCanvases(workspaceId)
  if (!listed.ok) return failure(listed.error.status, listed.error.code, listed.error.message)
  return { ok: true, value: listed.value }
}

export type CanvasProjectSummaryLite = {
  id: string
  name: string
  version: number
  status: 'active' | 'deleted'
}

export async function loadCanvas(
  workspaceId: string,
  canvasId: string,
): Promise<AssistantResult<CanvasProject>> {
  const opened = await openCanvas(workspaceId, canvasId)
  if (!opened.ok) return failure(opened.error.status, opened.error.code, opened.error.message)
  return { ok: true, value: opened.value }
}

export function createSyntheticCanvas(
  workspaceId: string,
  name: string,
): Promise<AssistantResult<CanvasProject>> {
  return send(canvasRoot(workspaceId), 'POST', { name, document: syntheticCanvasDocument() }, (record) => {
    const canvas = parseCanvas(record.canvas)
    if (!canvas || !IDENTIFIER.test(canvas.id)) return undefined
    return canvas
  })
}

export async function loadTextCapabilities(workspaceId: string): Promise<AssistantResult<ModelCapability[]>> {
  try {
    const list = await fetchModelCapabilities(modelSettingsBase(workspaceId, 'ic'), 'text.generate')
    return { ok: true, value: list.filter((item) => item.purpose === 'text.generate' && item.available) }
  } catch (error) {
    const failureRecord = error as { code?: unknown; message?: unknown; status?: unknown }
    return failure(
      typeof failureRecord.status === 'number' ? failureRecord.status : 0,
      typeof failureRecord.code === 'string' ? failureRecord.code : 'MODEL_SETTINGS_UNAVAILABLE',
      typeof failureRecord.message === 'string' ? failureRecord.message : '模型能力暂不可用',
    )
  }
}

export function listGrants(
  workspaceId: string,
  canvasId: string,
  signal?: AbortSignal,
): Promise<AssistantResult<AssistantGrant[]>> {
  return send(
    assistantPath(workspaceId, canvasId, '/grants'),
    'GET',
    undefined,
    parseList('grants', parseGrant),
    signal,
  )
}

export function createGrant(
  workspaceId: string,
  canvasId: string,
  input: { allowedTools: string[]; allowedNodeIds: string[]; videoAnalysisVersion?: number },
  signal?: AbortSignal,
): Promise<AssistantResult<{ grant: AssistantGrant; token: string | null }>> {
  return send(
    assistantPath(workspaceId, canvasId, '/grants'),
    'POST',
    input,
    (record) => {
      const grant = parseGrant(record.grant)
      if (grant && mediaGrant(grant.allowedTools)) return { grant, token: null }
      const token = text(record.token)
      return grant && token ? { grant, token } : undefined
    },
    signal,
  )
}

export function revokeGrant(
  workspaceId: string,
  canvasId: string,
  grantId: string,
  expectedRevision: number,
  signal?: AbortSignal,
): Promise<AssistantResult<AssistantGrant>> {
  return send(
    assistantPath(workspaceId, canvasId, `/grants/${encodeURIComponent(grantId)}/revoke`),
    'POST',
    { expectedRevision },
    (record) => parseGrant(record.grant),
    signal,
  )
}

export type ToolMode = 'native' | 'auto' | 'strict-json' | 'structured-json' | 'prompt-json'
export type RunAssistantInput = {
  toolMode?: ToolMode
  choiceAnswers?: number[]
  approveState?: string
  turnScope?: TurnScope
  expectedModel?: { modelId: string; configVersion: number }
  compression?: { accepted: true; canvasVersion: number; modelId: string; configVersion: number }
  idempotencyKey?: string
  previousTurnKey?: string
  selectedNodeIds?: string[]
  grantId?: string
  purpose: 'text.generate'
  profileKey: string
  parameters: Record<string, unknown>
  messages: Array<{ role: 'user' | 'assistant'; content: string }>
}

export function runAssistant(
  workspaceId: string,
  canvasId: string,
  input: RunAssistantInput,
  signal?: AbortSignal,
): Promise<AssistantResult<AssistantRunResponse>> {
  return send(assistantPath(workspaceId, canvasId, '/run'), 'POST', input, parseRunResponse, signal)
}

export function listChanges(
  workspaceId: string,
  canvasId: string,
  signal?: AbortSignal,
): Promise<AssistantResult<AssistantChange[]>> {
  return send(
    assistantPath(workspaceId, canvasId, '/changes'),
    'GET',
    undefined,
    parseList('changes', parseChangeRecord),
    signal,
  )
}

export function getChange(
  workspaceId: string,
  canvasId: string,
  changeId: string,
  signal?: AbortSignal,
): Promise<AssistantResult<AssistantChangeDetail>> {
  return send(
    assistantPath(workspaceId, canvasId, `/changes/${encodeURIComponent(changeId)}`),
    'GET',
    undefined,
    (record) => parseChangeDetail(record.change),
    signal,
  )
}

export function confirmChange(
  workspaceId: string,
  canvasId: string,
  changeId: string,
  adoptSuggestedTitle = false,
  signal?: AbortSignal,
): Promise<AssistantResult<{ change: AssistantChange; canvas: CanvasProject }>> {
  return send(
    assistantPath(workspaceId, canvasId, `/changes/${encodeURIComponent(changeId)}/confirm`),
    'POST',
    adoptSuggestedTitle ? { adoptSuggestedTitle: true } : {},
    (record) => {
      const change = parseChangeRecord(record.change)
      const canvas = parseCanvas(record.canvas)
      return change && canvas ? { change, canvas } : undefined
    },
    signal,
  )
}

export function rejectChange(
  workspaceId: string,
  canvasId: string,
  changeId: string,
  signal?: AbortSignal,
): Promise<AssistantResult<AssistantChange>> {
  return send(
    assistantPath(workspaceId, canvasId, `/changes/${encodeURIComponent(changeId)}/reject`),
    'POST',
    {},
    (record) => parseChangeRecord(record.change),
    signal,
  )
}

export function undoChange(
  workspaceId: string,
  canvasId: string,
  changeId: string,
  signal?: AbortSignal,
): Promise<AssistantResult<{ change: AssistantChange; canvas: CanvasProject }>> {
  return send(
    assistantPath(workspaceId, canvasId, `/changes/${encodeURIComponent(changeId)}/undo`),
    'POST',
    {},
    (record) => {
      const change = parseChangeRecord(record.change)
      const canvas = parseCanvas(record.canvas)
      return change && canvas ? { change, canvas } : undefined
    },
    signal,
  )
}

export function listAudit(
  workspaceId: string,
  canvasId: string,
  signal?: AbortSignal,
): Promise<AssistantResult<AssistantAudit[]>> {
  return send(
    assistantPath(workspaceId, canvasId, '/audit'),
    'GET',
    undefined,
    parseList('audit', parseAudit),
    signal,
  )
}

export function mediaCommand(
  workspaceId: string,
  canvasId: string,
  action: 'confirm' | 'reject' | 'history',
  body: JsonRecord,
  signal?: AbortSignal,
) {
  return send(
    assistantPath(workspaceId, canvasId, '/media/' + action),
    'POST',
    body,
    (record) => record,
    signal,
  )
}

export function readDialog(workspaceId: string, canvasId: string, body: JsonRecord, signal?: AbortSignal) {
  return send(assistantPath(workspaceId, canvasId, '/history'), 'POST', body, (record) => record, signal)
}

export function generationProfiles(workspaceId: string, purpose: string) {
  const base = modelSettingsBase(workspaceId, 'ic')
  return send(
    base + '/capabilities?purpose=' + encodeURIComponent(purpose),
    'GET',
    undefined,
    (record) => record,
  )
}
