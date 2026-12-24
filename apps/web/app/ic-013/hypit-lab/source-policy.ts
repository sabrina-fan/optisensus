const DEFAULT_MAX_BYTES = 64 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 10_000
const MAX_TEXT_BYTES = 64
const ALLOWED_MIME = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'image/png', 'image/jpeg'])
const SAFE_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/u

export type SourceDiagnosticCode =
  | 'SOURCE_PATH'
  | 'SOURCE_TYPE'
  | 'SOURCE_TOO_LARGE'
  | 'SOURCE_CREDENTIALS'
  | 'SOURCE_UNAUTHORIZED'
  | 'SOURCE_REDIRECT'
  | 'SOURCE_FETCH_FAILED'
  | 'SOURCE_TIMEOUT'

type SourceDiagnostic = {
  code: SourceDiagnosticCode
  message: string
  detail?: string
}

export type SourcePolicy = {
  allowedLinkOrigins: readonly string[]
  maxBytes?: number
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

export type UploadInput = {
  fileName: string
  bytes: Uint8Array
  mimeType: string
}

type ImportedSource = {
  kind: 'upload' | 'link'
  fileName: string
  origin: string
  mimeType: string
  bytes: number
  sha256: string
}

export type SourceResult = { ok: true; source: ImportedSource } | { ok: false; diagnostic: SourceDiagnostic }

class SourceError extends Error {
  readonly diagnostic: SourceDiagnostic

  constructor(diagnostic: SourceDiagnostic) {
    super(diagnostic.message)
    this.diagnostic = diagnostic
  }
}

function fail(code: SourceDiagnosticCode, message: string, detail?: string): never {
  const diagnostic: SourceDiagnostic = { code, message }
  if (detail !== undefined) diagnostic.detail = detail
  throw new SourceError(diagnostic)
}

function failure(error: unknown): { ok: false; diagnostic: SourceDiagnostic } {
  if (error instanceof SourceError) return { ok: false, diagnostic: error.diagnostic }
  const message = error instanceof Error ? error.message : '未知错误'
  return { ok: false, diagnostic: { code: 'SOURCE_FETCH_FAILED', message: '来源处理失败', detail: message } }
}

function policyLimits(policy: SourcePolicy): { maxBytes: number; timeoutMs: number } {
  const maxBytes = policy.maxBytes ?? DEFAULT_MAX_BYTES
  const timeoutMs = policy.timeoutMs ?? DEFAULT_TIMEOUT_MS
  if (!Number.isFinite(maxBytes) || maxBytes <= 0 || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    fail('SOURCE_UNAUTHORIZED', '来源策略上限不合法')
  }
  return { maxBytes, timeoutMs }
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.length)
  copy.set(bytes)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy)
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('')
}

function safeFileName(raw: string): string {
  if (!SAFE_FILE_NAME.test(raw) || raw.includes('..')) fail('SOURCE_PATH', `来源文件名不合法：${raw}`)
  return raw
}

export async function importOwnUpload(input: UploadInput, policy: SourcePolicy): Promise<SourceResult> {
  try {
    const limits = policyLimits(policy)
    const fileName = safeFileName(input.fileName)
    if (input.bytes.length === 0) fail('SOURCE_TYPE', '上传文件为空')
    if (input.bytes.length > limits.maxBytes) fail('SOURCE_TOO_LARGE', '上传文件超过大小上限')
    const mimeType = input.mimeType.trim().toLowerCase() || 'application/octet-stream'
    const sha256 = await sha256Hex(input.bytes)
    return {
      ok: true,
      source: {
        kind: 'upload',
        fileName,
        origin: 'upload:local',
        mimeType,
        bytes: input.bytes.length,
        sha256,
      },
    }
  } catch (error) {
    return failure(error)
  }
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

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return error.name === 'TimeoutError' || error.name === 'AbortError'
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

function responseMime(response: Response): string {
  const header = response.headers.get('content-type') ?? ''
  return header.split(';')[0]?.trim().toLowerCase() ?? ''
}

function assertLinkResponse(response: Response, maxBytes: number): void {
  if (response.type === 'opaqueredirect') fail('SOURCE_REDIRECT', '链接发生重定向，已拒绝')
  if (response.status >= 300 && response.status < 400) fail('SOURCE_REDIRECT', '链接发生重定向，已拒绝')
  if (response.status !== 200) fail('SOURCE_FETCH_FAILED', `链接返回状态 ${response.status}`)
  const declared = Number(response.headers.get('content-length') ?? 'NaN')
  if (Number.isFinite(declared) && declared > maxBytes) fail('SOURCE_TOO_LARGE', '链接文件超过大小上限')
  const contentType = responseMime(response)
  if (!ALLOWED_MIME.has(contentType)) fail('SOURCE_TYPE', `不支持的来源类型：${contentType || '未知'}`)
}

async function readLinkBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  let raw: ArrayBuffer
  try {
    raw = await response.arrayBuffer()
  } catch (error) {
    if (isTimeoutError(error)) fail('SOURCE_TIMEOUT', '链接导入超时')
    throw error
  }
  const bytes = new Uint8Array(raw)
  if (bytes.length > maxBytes) fail('SOURCE_TOO_LARGE', '链接文件超过大小上限')
  if (bytes.length === 0) fail('SOURCE_TYPE', '链接文件为空')
  return bytes
}

function linkFileName(url: URL): string {
  const last = url.pathname.split('/').at(-1) ?? ''
  let decoded: string
  try {
    decoded = decodeURIComponent(last)
  } catch {
    return 'linked-media'
  }
  if (decoded.length > MAX_TEXT_BYTES || !SAFE_FILE_NAME.test(decoded) || decoded.includes('..')) {
    return 'linked-media'
  }
  return decoded
}

export async function importAllowedLink(raw: string, policy: SourcePolicy): Promise<SourceResult> {
  try {
    const limits = policyLimits(policy)
    const url = validateLinkUrl(raw, policy)
    const response = await requestLink(url, policy, limits.timeoutMs)
    assertLinkResponse(response, limits.maxBytes)
    const bytes = await readLinkBytes(response, limits.maxBytes)
    return {
      ok: true,
      source: {
        kind: 'link',
        fileName: linkFileName(url),
        origin: url.origin,
        mimeType: responseMime(response),
        bytes: bytes.length,
        sha256: await sha256Hex(bytes),
      },
    }
  } catch (error) {
    return failure(error)
  }
}
