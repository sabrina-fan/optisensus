import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import {
  parseCreateEnvelope,
  parseDetailEnvelope,
  parseEnginesEnvelope,
  parseGrantEnvelope,
  parseProjectsEnvelope,
  parseRenderEnvelope,
  parseRetryEnvelope,
} from './popost-parsers.ts'
import type {
  PopostCreateResult,
  PopostDetail,
  PopostDownloadGrant,
  PopostEngine,
  PopostEngineId,
  PopostProject,
  PopostRender,
  PopostRenderKind,
  PopostRenderResult,
  PopostSpec,
} from './popost-types.ts'

export class PopostApiError extends Error {
  override readonly name = 'PopostApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' }

export function popostBasePath(workspaceId: string, projectId: string): string {
  return (
    `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}` +
    `/workbenches/ic/projects/${encodeURIComponent(projectId)}/popost`
  )
}

function jsonInit(method: 'POST' | 'PATCH', body: unknown): RequestInit {
  return { body: JSON.stringify(body), method, headers: JSON_HEADERS }
}

async function requestObject(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<JsonRecord> {
  const options = Object.assign({ cache: 'no-store', credentials: 'same-origin' }, init)
  let response: Response
  try {
    response = await fetch(path, options)
  } catch {
    throw new PopostApiError('POPOST_NETWORK_FAILED', '网络异常，请稍后重试', 0)
  }
  const payload = await readJsonRecord(response)
  if (response.ok) {
    if (payload) return payload
    throw new PopostApiError('POPOST_RESPONSE_INVALID', fallback, response.status)
  }
  const code = typeof payload?.code === 'string' ? payload.code : 'POPOST_REQUEST_FAILED'
  throw new PopostApiError(code, safeErrorMessage(payload, fallback), response.status)
}

async function parseOrThrow<T>(
  load: Promise<JsonRecord>,
  parse: (payload: unknown) => T | undefined,
  fallback: string,
): Promise<T> {
  const parsed = parse(await load)
  if (parsed !== undefined) return parsed
  throw new PopostApiError('POPOST_RESPONSE_INVALID', fallback, 200)
}

export function fetchPopostEngines(base: string): Promise<PopostEngine[]> {
  return parseOrThrow(
    requestObject(`${base}/engines`, undefined, '引擎许可加载失败'),
    parseEnginesEnvelope,
    '引擎许可响应异常',
  )
}

export function fetchPopostProjects(base: string): Promise<PopostProject[]> {
  return parseOrThrow(
    requestObject(`${base}/projects`, undefined, '场景工程加载失败'),
    parseProjectsEnvelope,
    '场景工程响应异常',
  )
}

export function fetchPopostDetail(base: string, popostId: string): Promise<PopostDetail> {
  return parseOrThrow(
    requestObject(`${base}/projects/${encodeURIComponent(popostId)}`, undefined, '场景工程详情加载失败'),
    parseDetailEnvelope,
    '场景工程响应异常',
  )
}

export type PopostCreateInput = { requestKey: string; name: string; spec: PopostSpec }
export type PopostPatchInput = { expectedVersion: number; name?: string; spec?: PopostSpec }
export type PopostRenderInput = { requestKey: string; engine: PopostEngineId; version: number }

export function createPopostProject(base: string, input: PopostCreateInput): Promise<PopostCreateResult> {
  return parseOrThrow(
    requestObject(`${base}/projects`, jsonInit('POST', input), '创建场景工程失败'),
    parseCreateEnvelope,
    '创建场景工程响应异常',
  )
}

export function updatePopostProject(
  base: string,
  popostId: string,
  input: PopostPatchInput,
): Promise<PopostDetail> {
  return parseOrThrow(
    requestObject(
      `${base}/projects/${encodeURIComponent(popostId)}`,
      jsonInit('PATCH', input),
      '保存场景工程失败',
    ),
    parseDetailEnvelope,
    '保存场景工程响应异常',
  )
}

// 渲染回执丢失时只读核对原单。明确的业务拒绝不得被历史成功记录掩盖。
async function recoverRender(
  error: unknown,
  base: string,
  popostId: string,
  matches: (render: PopostRender) => boolean,
): Promise<PopostRender> {
  if (
    !(error instanceof PopostApiError) ||
    !['WORKBENCH_UPSTREAM_UNAVAILABLE', 'POPOST_NETWORK_FAILED', 'POPOST_RESPONSE_INVALID'].includes(
      error.code,
    )
  )
    throw error
  const detail = await fetchPopostDetail(base, popostId)
  const render = detail.renders.find(matches)
  if (
    detail.project.popostId !== popostId ||
    !render ||
    render.popostId !== popostId ||
    render.status !== 'succeeded' ||
    !render.outputVersionId ||
    !render.outputSha256 ||
    !detail.versions.some((v) => v.version === render.version && v.snapshotDigest === render.snapshotDigest)
  )
    throw error
  return render
}

export async function createPopostRender(
  base: string,
  popostId: string,
  kind: PopostRenderKind,
  input: PopostRenderInput,
): Promise<PopostRenderResult> {
  const suffix = kind === 'preview' ? 'previews' : 'renders'
  const fallback = kind === 'preview' ? '生成场景预览失败' : '渲染场景成片失败'
  try {
    return await parseOrThrow(
      requestObject(
        `${base}/projects/${encodeURIComponent(popostId)}/${suffix}`,
        jsonInit('POST', input),
        fallback,
      ),
      parseRenderEnvelope,
      '场景渲染响应异常',
    )
  } catch (error) {
    const render = await recoverRender(
      error,
      base,
      popostId,
      (item) =>
        item.requestKey === input.requestKey &&
        item.kind === kind &&
        item.engine === input.engine &&
        item.version === input.version &&
        item.attempt === 1,
    )
    return { reused: true, render }
  }
}

export async function retryPopostRender(base: string, popostId: string, previous: PopostRender) {
  try {
    return await parseOrThrow(
      requestObject(
        `${base}/projects/${encodeURIComponent(popostId)}/renders/${encodeURIComponent(previous.renderId)}/retry`,
        jsonInit('POST', {}),
        '重试场景渲染失败',
      ),
      parseRetryEnvelope,
      '场景重试响应异常',
    )
  } catch (error) {
    return recoverRender(
      error,
      base,
      popostId,
      (item) =>
        item.renderId === previous.renderId &&
        item.requestKey === previous.requestKey &&
        item.version === previous.version &&
        item.snapshotDigest === previous.snapshotDigest &&
        item.engine === previous.engine &&
        item.kind === previous.kind &&
        item.attempt === previous.attempt + 1,
    )
  }
}

export function createPopostDownloadGrant(
  base: string,
  popostId: string,
  renderId: string,
): Promise<PopostDownloadGrant> {
  return parseOrThrow(
    requestObject(
      `${base}/projects/${encodeURIComponent(popostId)}/renders/${encodeURIComponent(renderId)}/download-grants`,
      jsonInit('POST', {}),
      '申请成片下载授权失败',
    ),
    parseGrantEnvelope,
    '下载授权响应异常',
  )
}

export async function fetchPlaybackBlob(url: string): Promise<string> {
  let response: Response
  try {
    response = await fetch(url, { cache: 'no-store', credentials: 'omit' })
  } catch {
    throw new PopostApiError('POPOST_PLAYBACK_FAILED', '预览输出读取失败', 0)
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new PopostApiError('POPOST_PLAYBACK_FAILED', '预览输出读取失败', response.status)
  }
  return URL.createObjectURL(await response.blob())
}

export function parseErrorText(error: unknown): { code: string | null; message: string } {
  if (error instanceof PopostApiError) return { code: error.code, message: error.message }
  if (error instanceof Error) return { code: null, message: error.message }
  return { code: null, message: '操作失败，请稍后重试' }
}
