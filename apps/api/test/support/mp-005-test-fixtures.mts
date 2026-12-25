import type { Mp005Simulator } from './mp-005-simulator.mts'
import { seedCredential } from './mp-005-test-support.mts'

type FailureCase = readonly [number, string, number, string, string]

export const FAILURE_CASES: readonly FailureCase[] = [
  [400, 'INVALID_REQUEST', 400, 'INVALID_INPUT', '请求参数不合法'],
  [400, 'MODEL_INVALID_PARAMETERS', 400, 'MODEL_INVALID_PARAMETERS', '模型参数不合法'],
  [400, 'MODEL_PURPOSE_MISMATCH', 400, 'MODEL_PURPOSE_MISMATCH', '模型用途不匹配'],
  [400, 'MODEL_CONFIG_INVALID', 503, 'MODEL_CONFIG_UNAVAILABLE', '模型配置暂不可用'],
  [401, 'UNAUTHENTICATED', 503, 'SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未通过中台校验'],
  [403, 'FORBIDDEN', 403, 'MODEL_ACCESS_DENIED', '无权使用该模型'],
  [403, 'MODEL_ACCESS_DENIED', 403, 'MODEL_ACCESS_DENIED', '无权使用该模型'],
  [403, 'MODEL_PROFILE_DISABLED', 403, 'MODEL_PROFILE_DISABLED', '模型已停用'],
  [403, 'MODEL_AUTHORIZATION_REVOKED', 403, 'MODEL_AUTHORIZATION_REVOKED', '模型授权已撤销'],
  [403, 'MODEL_AUTHORIZATION_EXPIRED', 403, 'MODEL_AUTHORIZATION_EXPIRED', '模型授权已过期'],
  [403, 'MODEL_CREDENTIAL_MISSING', 403, 'MODEL_CREDENTIAL_MISSING', '模型凭据不可用'],
  [403, 'MODEL_CREDENTIAL_REVOKED', 403, 'MODEL_CREDENTIAL_REVOKED', '模型凭据已撤销'],
  [404, 'MODEL_PROFILE_NOT_FOUND', 404, 'MODEL_PROFILE_NOT_FOUND', '模型配置不存在'],
  [404, 'MODEL_INVOCATION_NOT_FOUND', 404, 'MODEL_INVOCATION_NOT_FOUND', '模型调用不存在'],
  [409, 'MODEL_PROFILE_NOT_PUBLISHED', 409, 'MODEL_PROFILE_NOT_PUBLISHED', '模型配置尚未发布'],
  [409, 'MODEL_IDEMPOTENCY_CONFLICT', 409, 'MODEL_IDEMPOTENCY_CONFLICT', '幂等键对应不同请求'],
  [409, 'MODEL_INVOCATION_NOT_CANCELLABLE', 409, 'MODEL_INVOCATION_NOT_CANCELLABLE', '模型调用不可取消'],
  [409, 'MODEL_CANCEL_UNSUPPORTED', 409, 'MODEL_CANCEL_UNSUPPORTED', '供应商不支持取消'],
  [429, 'MODEL_RATE_LIMITED', 429, 'MODEL_RATE_LIMITED', '模型调用过于频繁，请稍后重试'],
  [415, 'CONTENT_TYPE_NOT_ALLOWED', 415, 'PLATFORM_CONTENT_TYPE_NOT_ALLOWED', '中台不支持该内容类型'],
  [500, 'MODEL_CONFIG_UNAVAILABLE', 503, 'MODEL_CONFIG_UNAVAILABLE', '模型配置暂不可用'],
  [502, 'MODEL_PROVIDER_REJECTED', 502, 'MODEL_PROVIDER_REJECTED', '模型供应商拒绝了请求'],
  [
    502,
    'MODEL_PROVIDER_UNAVAILABLE',
    502,
    'MODEL_PROVIDER_UNAVAILABLE',
    '模型供应商暂不可用，请稍后查单确认',
  ],
  [503, 'MODEL_CREDENTIAL_KEY_UNAVAILABLE', 503, 'MODEL_CREDENTIAL_KEY_UNAVAILABLE', '模型凭据密钥未配置'],
  [503, 'MODEL_CREDENTIAL_UNAVAILABLE', 503, 'MODEL_CREDENTIAL_UNAVAILABLE', '模型凭据服务不可用'],
  [503, 'MODELS_NOT_CONFIGURED', 503, 'PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试'],
  [502, 'UNKNOWN_PROVIDER_CODE', 503, 'PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试'],
  [500, 'INTERNAL_ERROR', 503, 'PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试'],
  [401, 'ANY_CODE', 503, 'SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未通过中台校验'],
  [403, 'ANY_CODE', 502, 'PLATFORM_REQUEST_FAILED', '中台拒绝或无法完成请求'],
]

const promptParameter = { prompt: { type: 'string' as const, required: true } }

function seedRejectionCredentials(simulator: Mp005Simulator, ns: string): void {
  for (const alias of ['vendor-a', 'vendor-r', 'vendor-jobs', 'vendor-nocancel', 'vendor-revoked']) {
    seedCredential(simulator, ns, alias)
  }
  simulator.seedCredential(ns, {
    alias: 'vendor-other',
    provider: 'mock',
    mode: 'mock',
    secret: 'synthetic-secret-vendor-other',
  })
  simulator.setCredentialStatus(ns, 'vendor-revoked', 'revoked')
}

function seedChatValid(simulator: Mp005Simulator, ns: string): void {
  simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey: 'chat-valid',
    displayName: '合成校验模型',
    modelId: 'vendor-valid-sync',
    provider: 'http',
    credentialAlias: 'vendor-a',
    capabilities: ['text.generate'],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 2, maxLength: 20 },
      temperature: { type: 'number', min: 0, max: 2, default: 0.2 },
      maxTokens: { type: 'integer', min: 1, max: 100 },
      mode: { type: 'enum', enum: ['fast', 'accurate'], default: 'fast' },
      flag: { type: 'boolean' },
    },
  })
}

function seedDefectiveProfiles(simulator: Mp005Simulator, ns: string): void {
  simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey: 'draft-model',
    displayName: '未发布草稿',
    modelId: 'vendor-draft-sync',
    provider: 'http',
    credentialAlias: 'vendor-a',
    published: false,
  })
  simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey: 'missing-cred',
    displayName: '缺少凭据',
    modelId: 'vendor-x-sync',
    provider: 'http',
    credentialAlias: 'absent-credential',
    parameters: promptParameter,
  })
  simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey: 'mismatch-cred',
    displayName: '提供商不匹配',
    modelId: 'vendor-x-sync',
    provider: 'http',
    credentialAlias: 'vendor-other',
    parameters: promptParameter,
  })
  simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey: 'revoked-cred',
    displayName: '凭据已撤销',
    modelId: 'vendor-sync-revoked',
    provider: 'http',
    credentialAlias: 'vendor-revoked',
    parameters: promptParameter,
  })
}

function seedWorkerProfiles(simulator: Mp005Simulator, ns: string): void {
  simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey: 'rate-limited',
    displayName: '限流模型',
    modelId: 'vendor-r-sync',
    provider: 'http',
    credentialAlias: 'vendor-r',
    parameters: promptParameter,
    rateLimit: { maxRequests: 1, windowMs: 60000 },
  })
  simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey: 'job-cancel',
    displayName: '可取消任务',
    modelId: 'vendor-jobs-async',
    provider: 'http',
    credentialAlias: 'vendor-jobs',
    parameters: promptParameter,
  })
  simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey: 'job-nocancel',
    displayName: '不支持取消任务',
    modelId: 'vendor-no-cancel-async',
    provider: 'http',
    credentialAlias: 'vendor-nocancel',
    parameters: promptParameter,
  })
}

export function seedRejectionModels(simulator: Mp005Simulator, ns: string): void {
  seedRejectionCredentials(simulator, ns)
  seedChatValid(simulator, ns)
  seedDefectiveProfiles(simulator, ns)
  seedWorkerProfiles(simulator, ns)
}
