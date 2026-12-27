import { randomUUID } from 'node:crypto'
import { readBoundedResponseText } from './platform-upload.ts'
import { resolveApiUploadLimits } from './upload-limits.ts'
import { accessFail } from './access-policy.js'
import { IdentityConfigError, type ServiceJwtConfig } from './identity-config.js'
import { MP002_PATHS } from './mp-002-contract.js'
import { platformRequestTimeoutMs, type PlatformConfig } from './platform-readiness.js'
import { failPlatformContentTypeIfDenied } from './platform-upstream-failures.js'
import { createServiceToken } from './service-token.js'

type RecordValue = Record<string, unknown>

type PlatformUploadedPart = {
  partNumber: number
  byteSize: number
  sha256: string
}

export type PlatformUpload = {
  uploadId: string
  status: string
  fileName: string
  contentType: string
  byteSize: number
  retentionClass: string
  partSizeBytes: number
  partCount: number
  uploadedParts: PlatformUploadedPart[]
  expiresAt: string
  graceUntil: string
  versionId?: string
  uploadGrant?: PlatformUploadGrant
}

type PlatformUploadGrant = {
  url: string
  method: string
  expiresAt: string
}

export type PlatformVersion = {
  versionId: string
  status: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  retentionClass: string
  createdAt: string
  graceUntil: string
  retentionUntil: string
}

export type PlatformReadGrant = {
  grantId: string
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

export type PlatformCaller = {
  ownerNamespace: string
  actorId: string
}

type PlatformErrorBody = {
  code?: string
  message?: string
  retryable?: boolean
}

function record(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function defined<T extends Record<string, unknown>>(
  value: T,
): value is { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.values(value).every((item) => item !== undefined)
}

function parseParts(value: unknown): PlatformUploadedPart[] | undefined {
  if (!Array.isArray(value)) return undefined
  const parts: PlatformUploadedPart[] = []
  for (const part of value) {
    const parsed = parsePart(part)
    if (!parsed) return undefined
    parts.push(parsed)
  }
  return parts
}

function parsePart(value: unknown): PlatformUploadedPart | undefined {
  const entry = record(value)
  if (!entry) return undefined
  const partNumber = num(entry.partNumber)
  const byteSize = num(entry.byteSize)
  const sha256 = text(entry.sha256)
  if (partNumber === undefined || byteSize === undefined || sha256 === undefined) return undefined
  return { partNumber, byteSize, sha256 }
}

function parseGrant(value: unknown): PlatformUploadGrant | undefined {
  const entry = record(value)
  if (!entry) return undefined
  const url = text(entry.url)
  const method = text(entry.method)
  const expiresAt = text(entry.expiresAt)
  if (!url || !method || !expiresAt) return undefined
  return { url, method, expiresAt }
}

function parseUpload(value: unknown): PlatformUpload | undefined {
  const entry = record(value)
  if (!entry) return undefined
  const fields = {
    uploadId: text(entry.uploadId),
    status: text(entry.status),
    fileName: text(entry.fileName),
    contentType: text(entry.contentType),
    byteSize: num(entry.byteSize),
    retentionClass: text(entry.retentionClass),
    partSizeBytes: num(entry.partSizeBytes),
    partCount: num(entry.partCount),
    expiresAt: text(entry.expiresAt),
    graceUntil: text(entry.graceUntil),
  }
  if (!defined(fields)) return undefined
  const uploadedParts = parseParts(entry.uploadedParts)
  if (!uploadedParts) return undefined
  const versionId = text(entry.versionId)
  const uploadGrant = parseGrant(entry.uploadGrant)
  return {
    ...fields,
    uploadedParts,
    ...(versionId === undefined ? {} : { versionId }),
    ...(uploadGrant === undefined ? {} : { uploadGrant }),
  }
}

function parseVersion(value: unknown): PlatformVersion | undefined {
  const entry = record(value)
  if (!entry) return undefined
  const fields = {
    versionId: text(entry.versionId),
    status: text(entry.status),
    sha256: text(entry.sha256),
    byteSize: num(entry.byteSize),
    contentType: text(entry.contentType),
    fileName: text(entry.fileName),
    retentionClass: text(entry.retentionClass),
    createdAt: text(entry.createdAt),
    graceUntil: text(entry.graceUntil),
    retentionUntil: text(entry.retentionUntil),
  }
  return defined(fields) ? fields : undefined
}

function parseReadGrant(value: unknown): PlatformReadGrant | undefined {
  const entry = record(value)
  if (!entry) return undefined
  const grantId = text(entry.grantId)
  const url = text(entry.url)
  const method = text(entry.method)
  const expiresAt = text(entry.expiresAt)
  const purpose = text(entry.purpose)
  const versionId = text(entry.versionId)
  if (!grantId || !url || !method || !expiresAt || !purpose || !versionId) return undefined
  return { grantId, url, method, expiresAt, purpose, versionId }
}

type FailureRule = {
  status: number
  codes?: readonly string[]
  code: string
  message: string
  http: number
  reason: string
}

const FAILURE_RULES: readonly FailureRule[] = [
  {
    status: 409,
    codes: ['ASSET_VERSION_UNAVAILABLE'],
    code: 'ASSET_VERSION_UNAVAILABLE',
    message: '素材版本不可用，请重新选择或上传',
    http: 409,
    reason: 'platform_version_unavailable',
  },
  {
    status: 422,
    codes: ['ASSET_DIGEST_MISMATCH'],
    code: 'ASSET_DIGEST_MISMATCH',
    message: '对象摘要不匹配',
    http: 422,
    reason: 'platform_digest_mismatch',
  },
  {
    status: 422,
    codes: ['ASSET_SIZE_MISMATCH'],
    code: 'ASSET_SIZE_MISMATCH',
    message: '对象大小不匹配',
    http: 422,
    reason: 'platform_size_mismatch',
  },
  {
    status: 422,
    codes: ['ASSET_CONTENT_INVALID'],
    code: 'ASSET_CONTENT_INVALID',
    message: '对象格式与声明类型不符',
    http: 422,
    reason: 'platform_content_invalid',
  },
  {
    status: 409,
    codes: ['UPLOAD_EXPIRED', 'UPLOAD_NOT_PENDING'],
    code: 'ASSET_UPLOAD_EXPIRED',
    message: '上传会话已结束，请重新选择或上传',
    http: 409,
    reason: 'platform_upload_closed',
  },
  {
    status: 409,
    codes: ['UPLOAD_INCOMPLETE'],
    code: 'ASSET_UPLOAD_INCOMPLETE',
    message: '上传分片不完整',
    http: 409,
    reason: 'platform_upload_incomplete',
  },
  {
    status: 403,
    codes: ['RESOURCE_ACCESS_DENIED', 'GRANT_DENIED'],
    code: 'ASSET_VERSION_UNAVAILABLE',
    message: '素材版本不可用，请重新选择或上传',
    http: 409,
    reason: 'platform_version_missing',
  },
]

function upstreamFailure(status: number, body: PlatformErrorBody | undefined): never {
  const code = body?.code ?? ''
  const rule = FAILURE_RULES.find(
    (candidate) =>
      candidate.status === status && (candidate.codes === undefined || candidate.codes.includes(code)),
  )
  if (rule) accessFail(rule.code, rule.message, rule.http, rule.reason)
  failPlatformContentTypeIfDenied(status, code)
  if (status >= 500) {
    accessFail('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'platform_unavailable')
  }
  accessFail('PLATFORM_REQUEST_FAILED', '中台拒绝或无法完成请求', 502, 'platform_rejected')
}

function parseErrorBody(value: unknown): PlatformErrorBody | undefined {
  const entry = record(value)
  if (!entry) return undefined
  return {
    ...(typeof entry.code === 'string' ? { code: entry.code } : {}),
    ...(typeof entry.message === 'string' ? { message: entry.message } : {}),
    ...(typeof entry.retryable === 'boolean' ? { retryable: entry.retryable } : {}),
  }
}

export class PlatformAssetsClient {
  constructor(
    private readonly platform: PlatformConfig,
    private readonly tokenConfig: ServiceJwtConfig | undefined,
  ) {}

  async request(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    caller: PlatformCaller,
    body?: unknown,
    extraScopes: readonly string[] = [],
    uploadClient?: 'browser',
  ): Promise<RecordValue> {
    const config = this.tokenConfig
    if (!config) {
      throw new IdentityConfigError('SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未配置私钥', 503)
    }
    const scopes = [
      ...new Set([...config.scope.split(/\s+/u), 'storage.read', 'storage.write', ...extraScopes]),
    ].filter((scope) => scope.length > 0)
    const { token } = createServiceToken(config, {
      ownerNamespace: caller.ownerNamespace,
      actorId: caller.actorId,
      scope: scopes.join(' '),
    })
    const traceId = randomUUID()
    let response: Response
    try {
      response = await fetch(`${this.platform.baseUrl}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Trace-Id': traceId,
          ...(uploadClient === 'browser' ? { 'x-upload-client': 'browser' } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: 'error',
        signal: AbortSignal.timeout(platformRequestTimeoutMs(this.platform)),
      })
    } catch {
      accessFail('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'platform_unavailable')
    }
    const text = await readBoundedResponseText(response, resolveApiUploadLimits().json)
    if (text === undefined) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
    }
    let payload: unknown
    try {
      payload = JSON.parse(text)
    } catch {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
    }
    if (!response.ok) upstreamFailure(response.status, parseErrorBody(payload))
    const parsed = record(payload)
    if (!parsed) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
    }
    return parsed
  }

  async createUpload(
    caller: PlatformCaller,
    input: {
      fileName: string
      contentType: string
      byteSize: number
      retentionClass?: 'temp' | 'original' | 'result'
    },
    uploadClient?: 'browser',
  ): Promise<PlatformUpload> {
    const payload = await this.request(
      'POST',
      MP002_PATHS.uploads,
      caller,
      {
        fileName: input.fileName,
        contentType: input.contentType,
        byteSize: input.byteSize,
        retentionClass: input.retentionClass ?? 'original',
      },
      [],
      uploadClient,
    )
    const upload = parseUpload(payload.upload)
    if (!upload || upload.uploadGrant?.method !== 'PUT') {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
    }
    return upload
  }

  async getUpload(caller: PlatformCaller, uploadId: string): Promise<PlatformUpload> {
    const payload = await this.request('GET', MP002_PATHS.upload(uploadId), caller)
    const upload = parseUpload(payload.upload)
    if (!upload) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
    }
    return upload
  }

  async renewUploadGrant(
    caller: PlatformCaller,
    uploadId: string,
    uploadClient?: 'browser',
  ): Promise<PlatformUpload> {
    const payload = await this.request(
      'POST',
      MP002_PATHS.uploadGrant(uploadId),
      caller,
      {},
      [],
      uploadClient,
    )
    const upload = parseUpload(payload.upload)
    if (!upload || upload.uploadId !== uploadId || upload.uploadGrant?.method !== 'PUT') {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
    }
    return upload
  }

  async completeUpload(
    caller: PlatformCaller,
    uploadId: string,
    input: { sha256: string; byteSize: number },
  ): Promise<{ version: PlatformVersion; deduplicated: boolean }> {
    const payload = await this.request('POST', MP002_PATHS.uploadComplete(uploadId), caller, input)
    const version = parseVersion(payload.version)
    if (!version || typeof payload.deduplicated !== 'boolean') {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
    }
    return { version, deduplicated: payload.deduplicated }
  }

  async getVersion(caller: PlatformCaller, versionId: string): Promise<PlatformVersion> {
    const payload = await this.request('GET', MP002_PATHS.asset(versionId), caller)
    const version = parseVersion(payload.version)
    if (!version) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
    }
    return version
  }

  async acquireHold(caller: PlatformCaller, versionId: string, holderId: string): Promise<void> {
    const payload = await this.request('POST', MP002_PATHS.holds(versionId), caller, { holderId })
    if (!record(payload.hold)) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
    }
  }

  async releaseHold(caller: PlatformCaller, versionId: string, holderId: string): Promise<void> {
    const payload = await this.request('DELETE', MP002_PATHS.hold(versionId, holderId), caller)
    if (!record(payload.hold)) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
    }
  }

  async issueReadGrant(
    caller: PlatformCaller,
    versionId: string,
    purpose: 'preview' | 'transfer',
  ): Promise<PlatformReadGrant> {
    const payload = await this.request('POST', MP002_PATHS.readGrants(versionId), caller, { purpose })
    const grant = parseReadGrant(payload.grant)
    if (!grant) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
    }
    return grant
  }
}
