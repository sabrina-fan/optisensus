import type { Cny } from './cny.ts'
export type ModelParameterType = 'string' | 'number' | 'integer' | 'boolean' | 'enum'

export type ModelParameterField = {
  type: ModelParameterType
  required: boolean
  default?: unknown
  min?: number
  max?: number
  minLength?: number
  maxLength?: number
  enum?: string[]
}

export type ModelRateLimit = { maxRequests: number; windowMs: number }

export type ChatModes = {
  api: 'chat.completions'
  nativeTools: boolean
  strictJsonSchema: boolean
  jsonSchema: boolean
  promptJson: boolean
  evidence: string
  limitations: string
}

export type ModelConfig = {
  chatModes?: ChatModes
  provider: string
  modelId: string
  credentialAlias: string
  capabilities: string[]
  parameters: Record<string, ModelParameterField>
  rateLimit: ModelRateLimit | null
  providerOptions: Record<string, unknown>
}

export type ModelConfigInput = Omit<ModelConfig, 'parameters'> & {
  parameters: Record<string, unknown>
}

export type ModelAuthorization = {
  state: 'active' | 'revoked'
  authorized: boolean
  expiresAt: string | null
}

export type ModelAdminProfile = {
  profileKey: string
  purpose: string
  displayName: string
  draft: ModelConfig
  publishedVersion: number | null
  enabled: boolean
  authorization: ModelAuthorization
  draftUpdatedBy: string
  draftUpdatedAt: string
  createdBy: string
  createdAt: string
  updatedAt: string
}

export type TextUsage = {
  meteredAt: string
  cachedInputTokens?: number
  uncachedInputTokens?: number
  reasoningTokens?: number
  nonReasoningOutputTokens?: number
  calculatedFeeCny?: string
  tariffVersion?: string
  tariffBand?: 'peak' | 'off_peak'
  inputRateCny?: string
  cacheRateCny?: string
  outputRateCny?: string
}
export type ModelUsage = {
  textDetails?: TextUsage
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  audioMs?: number
  providerFeeMicros?: number
  providerFeeCny?: Cny | null
}

export type ModelCapability = {
  chatModes?: ChatModes
  profileKey: string
  purpose: string
  displayName: string
  provider: string
  modelId: string
  capabilities: string[]
  configVersion: number
  parameters: Record<string, ModelParameterField>
  rateLimit: ModelRateLimit | null
  available: boolean
  unavailableReason: string | null
  authorization: ModelAuthorization
}

export type ModelInvocation = {
  invocationId: string
  status: string
  purpose: string
  profileKey: string
  configVersion: number
  provider: string
  modelId: string
  credentialAlias: string
  parameters: Record<string, unknown>
  inputDigest: string
  providerRequestId: string | null
  cancelRequested: boolean
  output: unknown
  error: { code: string; retryable: boolean } | null
  usage: ModelUsage | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type ConfigFormValues = {
  chatModes?: ChatModes
  provider: string
  modelId: string
  credentialAlias: string
  capabilities: string
  rateLimitMax: string
  rateLimitWindow: string
  providerOptions: string
  parameters: string
}

export type ModelFormResult<T> = { ok: true; value: T } | { ok: false; message: string }

export type ModelWorkbenchSelection = {
  purpose: string
  profileKey: string
  defaultParameters: Record<string, unknown>
  updatedByUserId: string
  updatedAt: string
}

export type ModelErrorPayload = { code: string; message: string }

export const MODEL_SENSITIVE_KEY =
  /(?:secret|token|password|passwd|api[_-]?key|private[_-]?key|credential|authorization|cookie|signature)/iu
