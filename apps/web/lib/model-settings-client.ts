import { readJsonRecord, safeErrorMessage } from './identity-client.ts'
import {
  parseCapabilitiesEnvelope,
  parseCredentialsEnvelope,
  parseErrorEnvelope,
  parseInvocationEnvelope,
  parseInvocationSubmitEnvelope,
  parseProfileEnvelope,
  parseProfilesEnvelope,
  parsePublishEnvelope,
  parseVersionsEnvelope,
  type ModelAdminProfile,
  type ModelCapability,
  type ModelConfigInput,
  type ModelCredential,
  type ModelInvocation,
  type ModelVersion,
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
    response = await fetch(path, requestInit(method, body))
  } catch {
    throw new ModelSettingsError('MODEL_SETTINGS_UNAVAILABLE', '业务服务暂不可用，请稍后重试', 0)
  }
  const payload = await readJsonRecord(response)
  if (!response.ok) {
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

function profilePath(base: string, profileKey: string): string {
  return `${base}/admin/profiles/${encodeURIComponent(profileKey)}`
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

export function fetchAdminProfiles(base: string, purpose?: string): Promise<ModelAdminProfile[]> {
  const search = purpose ? `?purpose=${encodeURIComponent(purpose)}` : ''
  return request(
    `${base}/admin/profiles${search}`,
    'GET',
    undefined,
    parseProfilesEnvelope,
    '模型配置响应异常',
  )
}

export function fetchAdminCredentials(base: string): Promise<ModelCredential[]> {
  return request(`${base}/admin/credentials`, 'GET', undefined, parseCredentialsEnvelope, '模型凭据响应异常')
}

export function fetchModelVersions(base: string, profileKey: string): Promise<ModelVersion[]> {
  return request(
    `${profilePath(base, profileKey)}/versions`,
    'GET',
    undefined,
    parseVersionsEnvelope,
    '模型版本响应异常',
  )
}

export type CreateProfileInput = {
  profileKey: string
  purpose: string
  displayName?: string
  config: ModelConfigInput
}

export function createAdminProfile(
  base: string,
  input: CreateProfileInput,
): Promise<{ profile: ModelAdminProfile }> {
  return request(
    `${base}/admin/profiles`,
    'POST',
    input,
    (payload) => {
      const profile = parseProfileEnvelope(payload)
      return profile ? { profile } : undefined
    },
    '新建模型配置响应异常',
  )
}

export function updateAdminDraft(
  base: string,
  profileKey: string,
  config: ModelConfigInput,
): Promise<ModelAdminProfile> {
  return request(
    profilePath(base, profileKey),
    'PUT',
    { config },
    parseProfileEnvelope,
    '保存模型草稿响应异常',
  )
}

export function publishAdminProfile(
  base: string,
  profileKey: string,
  changeSummary: string | null,
): Promise<{ profile: ModelAdminProfile; version: ModelVersion }> {
  return request(
    `${profilePath(base, profileKey)}/publish`,
    'POST',
    { changeSummary },
    parsePublishEnvelope,
    '发布模型版本响应异常',
  ) as Promise<{ profile: ModelAdminProfile; version: ModelVersion }>
}

export function rollbackAdminProfile(
  base: string,
  profileKey: string,
  targetVersion: number,
  changeSummary: string | null,
): Promise<{ profile: ModelAdminProfile; version: ModelVersion }> {
  return request(
    `${profilePath(base, profileKey)}/rollback`,
    'POST',
    { targetVersion, changeSummary },
    parsePublishEnvelope,
    '回退模型版本响应异常',
  ) as Promise<{ profile: ModelAdminProfile; version: ModelVersion }>
}

export function setAdminProfileEnabled(
  base: string,
  profileKey: string,
  enabled: boolean,
): Promise<ModelAdminProfile> {
  return request(
    `${profilePath(base, profileKey)}/${enabled ? 'enable' : 'disable'}`,
    'POST',
    {},
    parseProfileEnvelope,
    '更新模型启停状态响应异常',
  )
}

export function setAdminProfileAuthorization(
  base: string,
  profileKey: string,
  state: 'active' | 'revoked',
  expiresAt: string | null,
): Promise<ModelAdminProfile> {
  return request(
    `${profilePath(base, profileKey)}/authorization`,
    'POST',
    { state, expiresAt },
    parseProfileEnvelope,
    '更新模型授权响应异常',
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
