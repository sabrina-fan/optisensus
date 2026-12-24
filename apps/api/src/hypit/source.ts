import { createHash } from 'node:crypto'
import { diagnosticOf, fail, type HypitFailure, type HypitResult } from './errors.ts'

const DEFAULT_MAX_BYTES = 64 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 10_000
const ALLOWED_MIME = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'image/png', 'image/jpeg'])
const SAFE_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/u

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>

export type SourcePolicy = {
  allowedLinkOrigins: readonly string[]
  maxBytes?: number
  timeoutMs?: number
  fetchImpl?: FetchLike
}

export type ImportedSource = {
  kind: 'upload' | 'link'
  fileName: string
  origin: string
  mimeType: string
  bytes: number
  sha256: string
  data: Buffer
}

export type UploadSourceInput = {
  fileName: string
  bytes: Buffer
  mimeType: string
}

function sha256Hex(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function normalizeFileName(raw: string): string {
  if (!SAFE_FILE_NAME.test(raw) || raw.includes('..')) {
    fail('SOURCE_PATH', `来源文件名不合法：${raw}`)
  }
  return raw
}

function policyLimits(policy: SourcePolicy): { maxBytes: number; timeoutMs: number } {
  const maxBytes = policy.maxBytes ?? DEFAULT_MAX_BYTES
  const timeoutMs = policy.timeoutMs ?? DEFAULT_TIMEOUT_MS
  if (!Number.isFinite(maxBytes) || maxBytes <= 0 || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    fail('SOURCE_UNAUTHORIZED', '来源策略上限不合法')
  }
  return { maxBytes, timeoutMs }
}

function importOwnUploadUnsafe(input: UploadSourceInput, policy: SourcePolicy): ImportedSource {
  const limits = policyLimits(policy)
  const fileName = normalizeFileName(input.fileName)
  if (input.bytes.length === 0) fail('SOURCE_TYPE', '上传文件为空')
  if (input.bytes.length > limits.maxBytes) fail('SOURCE_TOO_LARGE', '上传文件超过大小上限')
  const mimeType = input.mimeType.trim().toLowerCase() || 'application/octet-stream'
  return {
    kind: 'upload',
    fileName,
    origin: 'upload:local',
    mimeType,
    bytes: input.bytes.length,
    sha256: sha256Hex(input.bytes),
    data: Buffer.from(input.bytes),
  }
}

export function importOwnUpload(
  input: UploadSourceInput,
  policy: SourcePolicy,
): HypitResult<{ source: ImportedSource }> {
  try {
    return { ok: true, source: importOwnUploadUnsafe(input, policy) }
  } catch (error) {
    return failure(error)
  }
}

function failure(error: unknown): HypitFailure {
  return { ok: false, diagnostic: diagnosticOf(error) }
}

function validateLinkUrl(raw: string, policy: SourcePolicy): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return fail('SOURCE_UNAUTHORIZED', '链接格式不合法')
  }
  if (url.username.length > 0 || url.password.length > 0) {
    fail('SOURCE_CREDENTIALS', '链接包含凭据，已拒绝')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    fail('SOURCE_UNAUTHORIZED', '仅允许 http(s) 参考片链接')
  }
  if (!policy.allowedLinkOrigins.includes(url.origin)) {
    fail('SOURCE_UNAUTHORIZED', `链接来源未授权：${url.origin}`)
  }
  return url
}

async function readLimitedBody(response: Response, maxBytes: number): Promise<Buffer> {
  if (response.body === null) return Buffer.from(await response.arrayBuffer())
  const reader = response.body.getReader()
  const chunks: Buffer[] = []
  let total = 0
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    const data = Buffer.from(chunk.value)
    total += data.length
    if (total > maxBytes) {
      await reader.cancel()
      fail('SOURCE_TOO_LARGE', '链接文件超过大小上限')
    }
    chunks.push(data)
  }
  return Buffer.concat(chunks)
}

function linkName(url: URL): string {
  const last = url.pathname.split('/').at(-1) ?? ''
  const decoded = decodeURIComponent(last)
  return SAFE_FILE_NAME.test(decoded) && !decoded.includes('..') ? decoded : 'linked-media'
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return error.name === 'TimeoutError' || error.name === 'AbortError'
}

function responseMime(response: Response): string {
  const header = response.headers.get('content-type') ?? ''
  return header.split(';')[0]?.trim().toLowerCase() ?? ''
}

async function requestLink(url: URL, policy: SourcePolicy, timeoutMs: number): Promise<Response> {
  const fetchImpl = policy.fetchImpl ?? ((input, init) => fetch(input, init))
  try {
    return await fetchImpl(url.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: [...ALLOWED_MIME].join(',') },
    })
  } catch (error) {
    if (isTimeoutError(error)) fail('SOURCE_TIMEOUT', '链接导入超时')
    const detail = error instanceof Error ? error.message : undefined
    fail('SOURCE_FETCH_FAILED', '链接下载失败', detail)
  }
}

function assertLinkResponse(response: Response, maxBytes: number): void {
  if (response.status >= 300 && response.status < 400) fail('SOURCE_REDIRECT', '链接发生重定向，已拒绝')
  if (response.status !== 200) fail('SOURCE_FETCH_FAILED', `链接返回状态 ${response.status}`)
  const declared = Number(response.headers.get('content-length') ?? 'NaN')
  if (Number.isFinite(declared) && declared > maxBytes) fail('SOURCE_TOO_LARGE', '链接文件超过大小上限')
  const contentType = responseMime(response)
  if (!ALLOWED_MIME.has(contentType)) fail('SOURCE_TYPE', `不支持的来源类型：${contentType || '未知'}`)
}

async function readLinkBody(response: Response, maxBytes: number): Promise<Buffer> {
  try {
    return await readLimitedBody(response, maxBytes)
  } catch (error) {
    if (isTimeoutError(error)) fail('SOURCE_TIMEOUT', '链接导入超时')
    throw error
  }
}

async function importAllowedLinkUnsafe(raw: string, policy: SourcePolicy): Promise<ImportedSource> {
  const limits = policyLimits(policy)
  const url = validateLinkUrl(raw, policy)
  const response = await requestLink(url, policy, limits.timeoutMs)
  assertLinkResponse(response, limits.maxBytes)
  const data = await readLinkBody(response, limits.maxBytes)
  if (data.length === 0) fail('SOURCE_TYPE', '链接文件为空')
  return {
    kind: 'link',
    fileName: linkName(url),
    origin: url.origin,
    mimeType: responseMime(response),
    bytes: data.length,
    sha256: sha256Hex(data),
    data,
  }
}

export async function importAllowedLink(
  url: string,
  policy: SourcePolicy,
): Promise<HypitResult<{ source: ImportedSource }>> {
  try {
    return { ok: true, source: await importAllowedLinkUnsafe(url, policy) }
  } catch (error) {
    return failure(error)
  }
}
