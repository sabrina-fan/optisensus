import { sendUploadPart } from './upload-part.ts'
import { UploadPartError } from './upload-grant.ts'
import { asRecord, readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import type {
  StudioAsset,
  StudioAssetVersion,
  StudioClientError,
  StudioJobEvent,
  StudioJobView,
  StudioPreviewFetch,
  StudioPreviewLinkResult,
  StudioReadinessResponse,
  StudioResult,
  StudioUpload,
} from './frame-studio-api-types.ts'
import { numberField } from './frame-studio-api-primitives.ts'
import { parseStudioAssets, parseCompletedUpload, parseStudioUpload } from './frame-studio-asset-parsers.ts'
import { parseStudioReadiness } from './frame-studio-readiness-parsers.ts'
import { parsePreviewLink, parseRevoke, parseStudioEvents } from './frame-studio-preview-parsers.ts'
import { parseStudioJob, parseStudioJobEnvelope, parseStudioJobs } from './frame-studio-job-parser.ts'

export type {
  StudioAsset,
  StudioAssetVersion,
  StudioClientError,
  StudioDisplay,
  StudioJobEvent,
  StudioJobView,
  StudioPreviewFetch,
  StudioPreviewLink,
  StudioPreviewLinkResult,
  StudioProbe,
  StudioReadinessResponse,
  StudioReadinessView,
  StudioResult,
  StudioSource,
  StudioUpload,
} from './frame-studio-api-types.ts'
export { parseStudioAssets, parseCompletedUpload, parseStudioUpload } from './frame-studio-asset-parsers.ts'
export { parseStudioReadiness } from './frame-studio-readiness-parsers.ts'
export { parsePreviewLink, parseStudioEvents } from './frame-studio-preview-parsers.ts'
export { parseStudioJob } from './frame-studio-job-parser.ts'

function clientError(
  response: Response,
  payload: JsonRecord | undefined,
  fallback: string,
): StudioClientError {
  const code = typeof payload?.code === 'string' ? payload.code : undefined
  return {
    status: response.status,
    ...(code === undefined ? {} : { code }),
    message: safeErrorMessage(payload, fallback),
    network: false,
  }
}

function networkError(message = '业务服务暂不可用，请稍后重试'): StudioClientError {
  return { status: 0, message, network: true }
}

function requestHeaders(init: RequestInit, rawBody = false): Headers {
  const headers = new Headers(init.headers)
  if (!rawBody) {
    headers.set('Accept', 'application/json')
    if (init.body !== undefined) headers.set('Content-Type', 'application/json')
  }
  return headers
}

type RequestOptions = {
  readonly fallback: string
  readonly invalid: string
  readonly rawBody?: boolean
}

async function requestJson<T>(
  path: string,
  init: RequestInit,
  parse: (payload: unknown) => T | undefined,
  options: RequestOptions,
): Promise<StudioResult<T>> {
  try {
    const response = await fetch(path, {
      ...init,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: requestHeaders(init, options.rawBody === true),
    })
    const payload = await readJsonRecord(response)
    if (response.status === 401) {
      if (typeof window !== 'undefined') window.location.assign('/login')
      return { ok: false, error: { status: 401, message: '会话已失效，请重新登录', network: false } }
    }
    if (!response.ok) return { ok: false, error: clientError(response, payload, options.fallback) }
    const parsed = parse(payload)
    if (parsed === undefined) {
      return {
        ok: false,
        error: { status: 502, code: 'INVALID_RESPONSE', message: options.invalid, network: false },
      }
    }
    return { ok: true, data: parsed }
  } catch {
    return { ok: false, error: networkError() }
  }
}

function frameJobsPath(base: string, suffix: string): string {
  return `${base}${suffix}`
}

export function listStudioAssets(base: string): Promise<StudioResult<StudioAsset[]>> {
  return requestJson(
    frameJobsPath(base, '/assets'),
    { method: 'GET', signal: AbortSignal.timeout(15_000) },
    parseStudioAssets,
    { fallback: '素材列表加载失败', invalid: '素材列表响应异常' },
  )
}

export function createStudioUpload(
  base: string,
  input: { fileName: string; contentType: string; byteSize: number },
): Promise<StudioResult<{ upload: StudioUpload }>> {
  return requestJson(
    frameJobsPath(base, '/assets/uploads'),
    { method: 'POST', body: JSON.stringify(input), signal: AbortSignal.timeout(30_000) },
    (payload) => {
      const upload = parseStudioUpload(payload)
      return upload === undefined ? undefined : { upload }
    },
    { fallback: '创建上传会话失败', invalid: '上传会话响应异常' },
  )
}

export function getStudioUpload(
  base: string,
  uploadId: string,
  renewDirect = false,
): Promise<StudioResult<{ upload: StudioUpload }>> {
  return requestJson(
    frameJobsPath(base, `/assets/uploads/${encodeURIComponent(uploadId)}${renewDirect ? '/grant' : ''}`),
    { method: renewDirect ? 'POST' : 'GET', signal: AbortSignal.timeout(15_000) },
    (payload) => {
      const upload = parseStudioUpload(payload)
      if (!upload || upload.uploadId !== uploadId || (renewDirect && !upload.direct)) return undefined
      return { upload }
    },
    { fallback: '读取上传会话失败', invalid: '上传会话响应异常' },
  )
}

export async function uploadStudioPart(
  base: string,
  { uploadId, contentType, direct }: Pick<StudioUpload, 'uploadId' | 'contentType' | 'direct'>,
  partNumber: number,
  bytes: Blob | ArrayBuffer,
): Promise<StudioResult<{ partNumber: number }>> {
  if (direct) {
    try {
      await sendUploadPart(direct, partNumber, contentType, bytes instanceof Blob ? bytes : new Blob([bytes]))
      return { ok: true, data: { partNumber } }
    } catch (error) {
      if (!(error instanceof UploadPartError)) return { ok: false, error: networkError() }
      return {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          status: error.status,
          network: error.status === 0,
          retryable: error.retryable,
        },
      }
    }
  }
  return requestJson(
    frameJobsPath(base, `/assets/uploads/${encodeURIComponent(uploadId)}/parts/${partNumber}`),
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body: bytes,
      signal: AbortSignal.timeout(45_000),
    },
    (payload) => {
      const row = asRecord(payload)
      if (row?.status !== 'ok') return undefined
      return { partNumber: numberField(row.partNumber) ?? partNumber }
    },
    { fallback: '分片上传失败', invalid: '分片上传响应异常', rawBody: true },
  )
}

export function completeStudioUpload(
  base: string,
  uploadId: string,
  body: { sha256: string; name: string; category: 'video'; purpose: 'source'; assetId?: string },
): Promise<StudioResult<{ asset: StudioAsset; version: StudioAssetVersion }>> {
  return requestJson(
    frameJobsPath(base, `/assets/uploads/${encodeURIComponent(uploadId)}/complete`),
    { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) },
    parseCompletedUpload,
    { fallback: '完成上传失败', invalid: '上传完成响应异常' },
  )
}

export function evaluateSourceReadiness(
  base: string,
  body: unknown,
): Promise<StudioResult<StudioReadinessResponse>> {
  return requestJson(
    frameJobsPath(base, '/source-readiness'),
    { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) },
    parseStudioReadiness,
    { fallback: '素材就绪核对失败', invalid: '素材就绪响应异常' },
  )
}

export function createStudioJob(
  base: string,
  body: unknown,
): Promise<StudioResult<{ job: StudioJobView; replayed: boolean }>> {
  return requestJson(
    frameJobsPath(base, ''),
    { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) },
    parseStudioJob,
    { fallback: '提交取帧任务失败', invalid: '取帧任务响应异常' },
  )
}

export function reconcileStudioJob(
  base: string,
  jobId: string,
): Promise<StudioResult<{ job: StudioJobView }>> {
  return requestJson(
    frameJobsPath(base, `/${encodeURIComponent(jobId)}/reconcile`),
    { method: 'POST', signal: AbortSignal.timeout(30_000) },
    parseStudioJobEnvelope,
    { fallback: '查单失败', invalid: '查单响应异常' },
  )
}

export function getStudioJob(base: string, jobId: string): Promise<StudioResult<{ job: StudioJobView }>> {
  return requestJson(
    frameJobsPath(base, `/${encodeURIComponent(jobId)}`),
    { method: 'GET', signal: AbortSignal.timeout(15_000) },
    parseStudioJobEnvelope,
    { fallback: '取帧任务加载失败', invalid: '取帧任务响应异常' },
  )
}

export function listStudioJobs(base: string): Promise<StudioResult<StudioJobView[]>> {
  return requestJson(
    frameJobsPath(base, ''),
    { method: 'GET', signal: AbortSignal.timeout(15_000) },
    parseStudioJobs,
    { fallback: '取帧任务列表加载失败', invalid: '取帧任务列表响应异常' },
  )
}

export function renewStudioJobAuthorization(
  base: string,
  jobId: string,
  authorizationExpiresAt: string,
): Promise<StudioResult<{ job: StudioJobView }>> {
  return requestJson(
    frameJobsPath(base, `/${encodeURIComponent(jobId)}/authorization`),
    {
      method: 'POST',
      body: JSON.stringify({ authorizationExpiresAt }),
      signal: AbortSignal.timeout(30_000),
    },
    parseStudioJobEnvelope,
    { fallback: '续签授权失败', invalid: '续签授权响应异常' },
  )
}

export function cancelStudioJob(base: string, jobId: string): Promise<StudioResult<{ job: StudioJobView }>> {
  return requestJson(
    frameJobsPath(base, `/${encodeURIComponent(jobId)}/cancel`),
    { method: 'POST', signal: AbortSignal.timeout(30_000) },
    parseStudioJobEnvelope,
    { fallback: '取消任务失败', invalid: '取消任务响应异常' },
  )
}

export function retryStudioJob(
  base: string,
  jobId: string,
  body: { readonly intentKey: string; readonly authorizationExpiresAt: string },
): Promise<StudioResult<{ job: StudioJobView; replayed: boolean }>> {
  return requestJson(
    frameJobsPath(base, `/${encodeURIComponent(jobId)}/retry`),
    {
      method: 'POST',
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    },
    parseStudioJob,
    { fallback: '手动重试失败', invalid: '手动重试响应异常' },
  )
}

export function listStudioEvents(base: string, jobId: string): Promise<StudioResult<StudioJobEvent[]>> {
  return requestJson(
    frameJobsPath(base, `/${encodeURIComponent(jobId)}/events`),
    { method: 'GET', signal: AbortSignal.timeout(15_000) },
    parseStudioEvents,
    { fallback: '事件历史加载失败', invalid: '事件历史响应异常' },
  )
}

export function issueStudioPreviewLink(
  base: string,
  jobId: string,
  mode: 'issue' | 'refresh',
): Promise<StudioPreviewLinkResult> {
  const suffix = mode === 'refresh' ? '/preview-links/refresh' : '/preview-links'
  return requestJson(
    frameJobsPath(base, `/${encodeURIComponent(jobId)}${suffix}`),
    { method: 'POST', signal: AbortSignal.timeout(15_000) },
    parsePreviewLink,
    {
      fallback: mode === 'refresh' ? '刷新预览链接失败' : '签发预览链接失败',
      invalid: '预览链接响应异常',
    },
  ).then((result) => (result.ok ? { ok: true, link: result.data } : result))
}

export function revokeStudioPreviewLink(
  base: string,
  jobId: string,
): Promise<StudioResult<{ revokedAt: string }>> {
  return requestJson(
    frameJobsPath(base, `/${encodeURIComponent(jobId)}/preview-revoke`),
    { method: 'POST', signal: AbortSignal.timeout(15_000) },
    parseRevoke,
    { fallback: '撤销预览链接失败', invalid: '撤销预览响应异常' },
  )
}

export function studioSourceVideoUrl(base: string, versionId: string): string {
  return frameJobsPath(base, `/sources/${encodeURIComponent(versionId)}/video`)
}

export function studioPreviewUrl(base: string, jobId: string, token: string): string {
  return frameJobsPath(base, `/${encodeURIComponent(jobId)}/preview/${encodeURIComponent(token)}`)
}

export async function fetchStudioPreview(url: string, range?: string): Promise<StudioPreviewFetch> {
  try {
    const response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        Accept: 'image/jpeg, image/*;q=0.8, */*;q=0.1',
        ...(range === undefined ? {} : { Range: range }),
      },
      signal: AbortSignal.timeout(15_000),
    })
    if (response.ok) {
      const blob = await response.blob()
      return {
        ok: true,
        status: response.status,
        blob,
        contentType: response.headers.get('content-type') ?? '',
        contentRange: response.headers.get('content-range'),
        acceptRanges: response.headers.get('accept-ranges'),
      }
    }
    const payload = await readJsonRecord(response)
    return { ok: false, error: clientError(response, payload, '读取预览图失败') }
  } catch {
    return { ok: false, error: networkError() }
  }
}
