import { IntegrationError, isRecord, type JsonRecord } from '../integration/safety.mts'
import {
  errorCodeOf,
  platformRequest,
  sha256Hex,
  signActor,
  type PlatformAuth,
  type PlatformCaller,
  type PlatformResponse,
  type TokenOverride,
} from './platform-http.mts'

export type StorageVersionView = {
  readonly versionId: string
  readonly status: string
  readonly sha256: string
  readonly byteSize: number
  readonly contentType: string
  readonly retentionClass: string
  readonly fileName: string
}

export type StorageTokenInput = {
  readonly baseUrl: string
  readonly token?: string
  readonly nextToken?: () => string
}

// 平台服务令牌带防重放（同 jti 只能使用一次），每次请求前签发新令牌。
function storageTokenOf(input: StorageTokenInput): string {
  if (input.nextToken !== undefined) return input.nextToken()
  if (input.token !== undefined) return input.token
  throw new IntegrationError('STORAGE_TOKEN_MISSING', '存储请求缺少服务令牌')
}

function parseStorageVersion(raw: JsonRecord): StorageVersionView {
  return {
    versionId: String(raw.versionId),
    status: String(raw.status),
    sha256: String(raw.sha256),
    byteSize: Number(raw.byteSize),
    contentType: String(raw.contentType),
    retentionClass: String(raw.retentionClass),
    fileName: String(raw.fileName),
  }
}

export async function getStorageVersion(
  input: StorageTokenInput,
  versionId: string,
): Promise<{ status: number; version?: StorageVersionView; response: PlatformResponse }> {
  const response = await platformRequest(`${input.baseUrl}/v1/storage/assets/${versionId}`, {
    token: storageTokenOf(input),
  })
  if (response.status !== 200 || !isRecord(response.json) || !isRecord(response.json.version)) {
    return { status: response.status, response }
  }
  return { status: response.status, version: parseStorageVersion(response.json.version), response }
}

export async function readStorageVersionBytes(
  input: StorageTokenInput,
  versionId: string,
): Promise<{ status: number; bytes: Buffer; grantUrlPresent: boolean }> {
  const grant = await platformRequest(`${input.baseUrl}/v1/storage/assets/${versionId}/read-grants`, {
    method: 'POST',
    token: storageTokenOf(input),
    body: { purpose: 'transfer' },
  })
  if (grant.status !== 200 && grant.status !== 201) {
    return { status: grant.status, bytes: Buffer.alloc(0), grantUrlPresent: false }
  }
  const url = isRecord(grant.json) && isRecord(grant.json.grant) ? grant.json.grant.url : undefined
  if (typeof url !== 'string') {
    throw new IntegrationError('PLATFORM_RESPONSE_INVALID', '读取授权缺少地址')
  }
  const bytesResponse = await platformRequest(url, { timeoutMs: 15_000 })
  return { status: bytesResponse.status, bytes: bytesResponse.bytes, grantUrlPresent: true }
}

export type WriteGrantResult = {
  readonly writeId: string
  readonly grantUrl: string
  readonly response: PlatformResponse
}

export async function createWriteGrant(
  input: StorageTokenInput,
  body: {
    readonly contentType: string
    readonly maxBytes: number
    readonly retentionClass?: 'result' | 'source' | 'temp'
  },
): Promise<WriteGrantResult> {
  const response = await platformRequest(`${input.baseUrl}/v1/storage/write-grants`, {
    method: 'POST',
    token: storageTokenOf(input),
    body,
  })
  if (response.status !== 201 || !isRecord(response.json) || !isRecord(response.json.grant)) {
    throw new IntegrationError(
      'PLATFORM_WRITE_GRANT_FAILED',
      `创建写授权失败（${response.status} ${errorCodeOf(response) ?? 'UNKNOWN'}）`,
    )
  }
  const writeId = response.json.writeId
  const grantUrl = response.json.grant.url
  if (typeof writeId !== 'string' || typeof grantUrl !== 'string') {
    throw new IntegrationError('PLATFORM_RESPONSE_INVALID', '写授权响应缺少 writeId 或地址')
  }
  return { writeId, grantUrl, response }
}

export async function putWriteGrant(
  grantUrl: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<PlatformResponse> {
  return platformRequest(grantUrl, {
    method: 'PUT',
    bodyBytes: bytes,
    contentType,
  })
}

export async function completeWriteGrant(
  input: StorageTokenInput,
  writeId: string,
  body: { readonly sha256: string; readonly fileName?: string },
): Promise<PlatformResponse> {
  return platformRequest(`${input.baseUrl}/v1/storage/write-grants/${writeId}/complete`, {
    method: 'POST',
    token: storageTokenOf(input),
    body,
  })
}

export type TempVersionResult = {
  readonly writeId: string
  readonly versionId: string
  readonly sha256: string
  readonly byteSize: number
}

export type CreateVersionOptions = {
  readonly contentType: string
  readonly retentionClass: 'result' | 'source' | 'temp'
  readonly fileName: string
  readonly complete?: boolean
  readonly holdHolderId?: string
}

function completedVersionId(completed: PlatformResponse): string {
  const versionId =
    isRecord(completed.json) && isRecord(completed.json.version)
      ? completed.json.version.versionId
      : undefined
  if (typeof versionId !== 'string') {
    throw new IntegrationError('PLATFORM_RESPONSE_INVALID', '完成写授权缺少版本标识')
  }
  return versionId
}

async function completeVersion(
  input: StorageTokenInput,
  grant: WriteGrantResult,
  bytes: Buffer,
  options: CreateVersionOptions,
): Promise<TempVersionResult & { readonly holdStatus?: number }> {
  const completed = await completeWriteGrant(input, grant.writeId, {
    sha256: sha256Hex(bytes),
    fileName: options.fileName,
  })
  if (completed.status !== 201 && completed.status !== 200) {
    throw new IntegrationError(
      'PLATFORM_WRITE_COMPLETE_FAILED',
      `完成写授权失败（${completed.status} ${errorCodeOf(completed) ?? 'UNKNOWN'}）`,
    )
  }
  const versionId = completedVersionId(completed)
  const base: TempVersionResult = {
    writeId: grant.writeId,
    versionId,
    sha256: sha256Hex(bytes),
    byteSize: bytes.length,
  }
  if (options.holdHolderId === undefined) return base
  const hold = await acquireHold(input, versionId, options.holdHolderId)
  return { ...base, holdStatus: hold.status }
}

export async function createCompletedWriteVersion(
  input: StorageTokenInput,
  bytes: Buffer,
  options: CreateVersionOptions,
): Promise<TempVersionResult & { readonly holdStatus?: number }> {
  const grant = await createWriteGrant(input, {
    contentType: options.contentType,
    maxBytes: Math.max(bytes.length, 1024),
    retentionClass: options.retentionClass,
  })
  const uploaded = await putWriteGrant(grant.grantUrl, bytes, options.contentType)
  if (uploaded.status !== 200) {
    throw new IntegrationError('PLATFORM_WRITE_FAILED', `写入授权对象失败（${uploaded.status}）`)
  }
  if (options.complete === false) {
    return {
      writeId: grant.writeId,
      versionId: '',
      sha256: sha256Hex(bytes),
      byteSize: bytes.length,
    }
  }
  return completeVersion(input, grant, bytes, options)
}

export async function acquireHold(
  input: StorageTokenInput,
  versionId: string,
  holderId: string,
): Promise<PlatformResponse> {
  return platformRequest(`${input.baseUrl}/v1/storage/assets/${versionId}/holds`, {
    method: 'POST',
    token: storageTokenOf(input),
    body: { holderId },
  })
}

export async function releaseHold(
  input: StorageTokenInput,
  versionId: string,
  holderId: string,
): Promise<PlatformResponse> {
  return platformRequest(
    `${input.baseUrl}/v1/storage/assets/${versionId}/holds/${encodeURIComponent(holderId)}`,
    {
      method: 'DELETE',
      token: storageTokenOf(input),
    },
  )
}

export async function runStorageCleanup(
  input: StorageTokenInput,
  phase: 'mark' | 'delete' | 'all' = 'all',
): Promise<JsonRecord> {
  const response = await platformRequest(`${input.baseUrl}/v1/storage/cleanup/run`, {
    method: 'POST',
    token: storageTokenOf(input),
    body: { phase },
  })
  if (response.status !== 200 || !isRecord(response.json) || !isRecord(response.json.cleanup)) {
    throw new IntegrationError(
      'PLATFORM_CLEANUP_FAILED',
      `执行存储清理失败（${response.status} ${errorCodeOf(response) ?? 'UNKNOWN'}）`,
    )
  }
  return response.json.cleanup
}

export function scopeTokenInput(input: {
  readonly auth: PlatformAuth
  readonly baseUrl: string
  readonly scope: PlatformCaller
  readonly override?: TokenOverride
  readonly actor?: 'primary' | 'second'
  readonly tokenScope?: string
}): StorageTokenInput {
  return {
    baseUrl: input.baseUrl,
    nextToken: () =>
      signActor({
        auth: input.auth,
        ownerNamespace: input.scope.ownerNamespace,
        actorId: input.scope.actorId,
        ...(input.actor === undefined ? {} : { actor: input.actor }),
        ...(input.tokenScope === undefined ? {} : { scope: input.tokenScope }),
        ...(input.override === undefined ? {} : { override: input.override }),
      }),
  }
}

export function decodeCompleteWrite(response: PlatformResponse): string | undefined {
  if (!isRecord(response.json) || !isRecord(response.json.version)) return undefined
  const versionId = response.json.version.versionId
  return typeof versionId === 'string' ? versionId : undefined
}
