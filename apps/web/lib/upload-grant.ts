import { asRecord } from './identity-client.ts'

export type PartGrant = { url: string; method?: unknown; expiresAt?: unknown }

export class UploadPartError extends Error {
  readonly code: string
  readonly status: number
  readonly retryable: boolean
  toJSON() {
    return { code: this.code, message: this.message, retryable: this.retryable }
  }
  constructor(code: string, message: string, status = 502, retryable = false) {
    super(message)
    this.code = code
    this.status = status
    this.retryable = retryable
  }
}

const messages = new Map([
  ['GRANT_EXPIRED', '上传授权已过期，请重新申请'],
  ['UPLOAD_EXPIRED', '上传会话已过期，请重新上传'],
  ['GRANT_INVALID', '上传授权无效，请重新申请'],
  ['GRANT_REVOKED', '上传授权已撤销，请检查权限'],
  ['RESOURCE_ACCESS_DENIED', '上传权限不足'],
  ['UPLOAD_GRANT_FORBIDDEN', '无权续签上传授权'],
  ['UPLOAD_PART_EXISTS', '分片已完成'],
  ['UPLOAD_NOT_PENDING', '上传会话已结束'],
  ['PART_SIZE_MISMATCH', '上传分片大小不符'],
  ['DIGEST_MISMATCH', '上传分片摘要不符'],
  ['CONTENT_TYPE_NOT_ALLOWED', '不支持此上传类型'],
  ['COS_UNAVAILABLE', '存储服务暂不可用'],
])

export function uploadFailure(status: number, payload?: unknown) {
  const error = asRecord(payload)
  const code = typeof error?.code === 'string' ? error.code : ''
  const message = messages.get(code)
  const denied = status === 401 || status === 403
  const retryable = !denied && (typeof error?.retryable === 'boolean' ? error.retryable : status >= 500)
  if (message) return new UploadPartError(code, message, status, retryable)
  return new UploadPartError(
    denied ? 'UPLOAD_FORBIDDEN' : 'UPLOAD_PART_FAILED',
    denied ? '上传授权失效或权限不足' : '分片上传失败',
    status,
    retryable,
  )
}

export function invalidGrant(): never {
  throw new UploadPartError('UPLOAD_GRANT_INVALID', '上传授权无效，请重新申请')
}

export function requireCurrent(value: unknown): void {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT/u.test(value) || !(Date.parse(value) > Date.now()))
    invalidGrant()
}

function single(url: URL, key: string): string {
  const values = url.searchParams.getAll(key)
  return values.length === 1 && values[0]?.trim() ? values[0] : invalidGrant()
}

function checkedUrl(raw: string): URL {
  if (!URL.canParse(raw) || raw.includes('#') || /[\s\\]/u.test(raw)) invalidGrant()
  const url = new URL(raw)
  if (url.username || url.password) invalidGrant()
  return url
}

function local(url: URL): boolean {
  return (
    (process.env.NODE_ENV === 'test' || process.env.NODE_ENV === 'development') &&
    url.protocol === 'http:' &&
    url.hostname === '127.0.0.1' &&
    url.origin === process.env.NEXT_PUBLIC_COS_LOOPBACK_ORIGIN
  )
}

export function directGrant(grant: PartGrant): boolean {
  const url = checkedUrl(grant.url)
  if (!url.searchParams.has('transport')) {
    if (url.protocol !== 'https:' && url.protocol !== 'http:') invalidGrant()
    return false
  }
  if (single(url, 'transport') !== 'cos-direct-v1' || grant.method !== 'PUT') invalidGrant()
  requireCurrent(grant.expiresAt)
  if (url.protocol !== 'https:' && !local(url)) invalidGrant()
  if (!/\/v1\/cos\/grants\/[\w-]+$/u.test(url.pathname) || url.searchParams.size !== 2) invalidGrant()
  single(url, 'sig')
  return true
}

const bucket = /^[a-z0-9][a-z0-9-]*-\d+\.cos\.[a-z][a-z0-9-]*\.myqcloud\.com$/u

function validTime(value: string): boolean {
  if (!/^\d+;\d+$/u.test(value)) return false
  const [start, end] = value.split(';')
  const now = Date.now() / 1000
  return Number(start) <= now && now < Number(end)
}

function hasSignedFields(url: URL): boolean {
  const fields = single(url, 'q-header-list').split(';')
  const required = ['content-length', 'content-type', 'host', 'x-cos-forbid-overwrite']
  if (!required.every((name) => fields.includes(name)) || fields.length !== required.length) return false
  if (!validTime(single(url, 'q-sign-time')) || !validTime(single(url, 'q-key-time'))) return false
  single(url, 'q-ak')
  single(url, 'x-cos-security-token')
  return single(url, 'q-sign-algorithm') === 'sha1' && /^[a-f0-9]{40}$/u.test(single(url, 'q-signature'))
}

export function signedTarget(value: unknown, contentType: string) {
  const direct = asRecord(value)
  if (typeof direct?.url !== 'string' || direct.method !== 'PUT') invalidGrant()
  requireCurrent(direct.expiresAt)
  const headers = asRecord(direct.headers)
  if (
    headers?.['content-type'] !== contentType ||
    headers['x-cos-forbid-overwrite'] !== 'true' ||
    Object.keys(headers).length !== 2
  )
    invalidGrant()
  const url = checkedUrl(direct.url)
  const official = url.protocol === 'https:' && !url.port && bucket.test(url.hostname)
  if (url.pathname === '/' || !(official || local(url)) || !hasSignedFields(url)) invalidGrant()
  return direct.url
}
