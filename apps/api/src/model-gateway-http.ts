import { accessFail } from './access-policy.js'
import { ModelConfigRejected } from './model-config-rejected.js'
import { IdentityConfigError, type ServiceJwtConfig } from './identity-config.js'
import { parseEnvelope } from './mp-005-views.js'
import { legacyFields } from './mp-005-video-controls.ts'
import {
  MP005_ROOT,
  MP005_V09_ROOT,
  MP005_LEGACY,
  isRecord,
  MP005_PATHS,
  platformTraceId,
} from './mp-005-contract.js'
import { platformRequestTimeoutMs, type PlatformConfig } from './platform-readiness.js'
import { failPlatformContentTypeIfDenied, platformProblemCode } from './platform-upstream-failures.js'
import { createServiceToken } from './service-token.js'

export type ModelGatewayCaller = {
  readonly ownerNamespace: string
  readonly actorId: string
}

type GatewayScope = 'model.read' | 'model.execute'

export type GatewayRequestOptions = {
  readonly scope: GatewayScope
  readonly caller: ModelGatewayCaller
  readonly traceId: string
  readonly body?: unknown
  readonly headers?: Record<string, string>
}

export type RequestResult = { readonly status: number; readonly payload: unknown }

type FailureRule = readonly [
  status: number,
  platformCode: string,
  http: number,
  code: string,
  message: string,
]

type FailurePolicy = 'validation' | 'execution'
type GatewayRoute = { readonly method: string; readonly path: string }

const FAILURE_RULES: readonly FailureRule[] = [
  [400, 'INVALID_REQUEST', 400, 'INVALID_INPUT', '请求参数不合法'],
  [400, 'MODEL_INVALID_PARAMETERS', 400, 'MODEL_INVALID_PARAMETERS', '模型参数不合法'],
  [400, 'MODEL_PURPOSE_MISMATCH', 400, 'MODEL_PURPOSE_MISMATCH', '模型用途不匹配'],
  [400, 'MODEL_CONFIG_INVALID', 400, 'MODEL_CONFIG_INVALID', '模型配置不合法'],
  [401, 'UNAUTHENTICATED', 503, 'SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未通过中台校验'],
  [403, 'FORBIDDEN', 403, 'MODEL_ACCESS_DENIED', '无权使用该模型'],
  [403, 'MODEL_ACCESS_DENIED', 403, 'MODEL_ACCESS_DENIED', '无权使用该模型'],
  [403, 'USAGE_ACCESS_DENIED', 403, 'USAGE_ACCESS_DENIED', '无权访问用量记录'],
  [403, 'MODEL_PROFILE_DISABLED', 403, 'MODEL_PROFILE_DISABLED', '模型已停用'],
  [403, 'MODEL_AUTHORIZATION_REVOKED', 403, 'MODEL_AUTHORIZATION_REVOKED', '模型授权已撤销'],
  [403, 'MODEL_AUTHORIZATION_EXPIRED', 403, 'MODEL_AUTHORIZATION_EXPIRED', '模型授权已过期'],
  [403, 'MODEL_CREDENTIAL_MISSING', 403, 'MODEL_CREDENTIAL_MISSING', '模型凭据不可用'],
  [403, 'MODEL_CREDENTIAL_REVOKED', 403, 'MODEL_CREDENTIAL_REVOKED', '模型凭据已撤销'],
  [404, 'MODEL_PROFILE_NOT_FOUND', 404, 'MODEL_PROFILE_NOT_FOUND', '模型配置不存在'],
  [404, 'USAGE_NOT_FOUND', 404, 'USAGE_NOT_FOUND', '用量记录不存在'],
  [404, 'MODEL_VERSION_NOT_FOUND', 404, 'MODEL_VERSION_NOT_FOUND', '模型版本不存在'],
  [404, 'MODEL_INVOCATION_NOT_FOUND', 404, 'MODEL_INVOCATION_NOT_FOUND', '模型调用不存在'],
  [404, 'MODEL_CREDENTIAL_NOT_FOUND', 404, 'MODEL_CREDENTIAL_NOT_FOUND', '模型凭据不存在'],
  [409, 'PRICE_CHANGED', 409, 'PRICE_CHANGED', '模型价格已更新，请重新核价'],
  [409, 'PRICE_NOT_FOUND', 409, 'PRICE_NOT_FOUND', '当前规格暂无生效价目，请联系管理员'],
  [409, 'INSUFFICIENT_FUNDS', 409, 'INSUFFICIENT_FUNDS', '模型账户可用额度不足，请核对余额'],
  [409, 'MODEL_CONFIG_CHANGED', 409, 'MODEL_CONFIG_CHANGED', '模型配置已更新，请重新核价'],
  [409, 'MODEL_PROFILE_EXISTS', 409, 'MODEL_PROFILE_EXISTS', '模型配置已存在'],
  [409, 'MODEL_CREDENTIAL_EXISTS', 409, 'MODEL_CREDENTIAL_EXISTS', '模型凭据已存在'],
  [409, 'MODEL_PROFILE_NOT_PUBLISHED', 409, 'MODEL_PROFILE_NOT_PUBLISHED', '模型配置尚未发布'],
  [409, 'MODEL_IDEMPOTENCY_CONFLICT', 409, 'MODEL_IDEMPOTENCY_CONFLICT', '幂等键对应不同请求'],
  [409, 'MODEL_INVOCATION_NOT_CANCELLABLE', 409, 'MODEL_INVOCATION_NOT_CANCELLABLE', '模型调用不可取消'],
  [409, 'MODEL_CANCEL_UNSUPPORTED', 409, 'MODEL_CANCEL_UNSUPPORTED', '供应商不支持取消'],
  [422, 'MODEL_MODE_UNSUPPORTED', 422, 'MODEL_MODE_UNSUPPORTED', '当前模型档案未声明支持该对话模式'],
  [422, 'MODEL_SCHEMA_UNSUPPORTED', 422, 'MODEL_SCHEMA_UNSUPPORTED', '请求结构超出严格模式支持范围'],
  [422, 'MODEL_DEPTH_UNSUPPORTED', 422, 'MODEL_DEPTH_UNSUPPORTED', '模型供应商不支持逐帧深度输出'],
  [422, 'MODEL_GENERATION_UNSUPPORTED', 422, 'MODEL_GENERATION_UNSUPPORTED', '模型供应商不支持该生成任务'],
  [
    422,
    'MODEL_GENERATION_COMBINATION_UNSUPPORTED',
    422,
    'MODEL_GENERATION_COMBINATION_UNSUPPORTED',
    '模型不支持该生成参数组合',
  ],
  [
    422,
    'MODEL_GENERATION_AUTHORIZATION_REQUIRED',
    422,
    'MODEL_GENERATION_AUTHORIZATION_REQUIRED',
    '模型生成缺少真人授权',
  ],
  [429, 'MODEL_RATE_LIMITED', 429, 'MODEL_RATE_LIMITED', '模型调用过于频繁，请稍后重试'],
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
]

export function responseInvalid(): never {
  accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
}

function matchRule(status: number, code: string): FailureRule | undefined {
  return FAILURE_RULES.find((item) => item[0] === status && item[1] === code)
}

function isModelSubmission(route?: GatewayRoute): boolean {
  return (
    route?.method === 'POST' && (route.path === MP005_PATHS.invocations || route.path === MP005_PATHS.stream)
  )
}

function failIfCostAccountMissing(status: number, code: string | undefined, route?: GatewayRoute): void {
  if (
    status === 409 &&
    code === 'ACCOUNT_NOT_FOUND' &&
    route?.method === 'POST' &&
    (route.path === MP005_PATHS.costQuote || route.path === MP005_PATHS.invocations)
  ) {
    accessFail(code, '模型费用账户未配置', 409, 'account_not_found')
  }
}

function failUnmappedRequest(status: number, code: string | undefined): never {
  failPlatformContentTypeIfDenied(status, code)
  if (status === 401) {
    accessFail(
      'SERVICE_IDENTITY_NOT_CONFIGURED',
      '业务服务身份未通过中台校验',
      503,
      'service_identity_rejected',
    )
  }
  if (status >= 500) {
    accessFail('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'platform_unavailable')
  }
  accessFail('PLATFORM_REQUEST_FAILED', '中台拒绝或无法完成请求', 502, 'platform_rejected')
}

export function failModelUpstream(
  status: number,
  payload: unknown,
  policy: FailurePolicy,
  route?: GatewayRoute,
): never {
  const code = platformProblemCode(payload, route?.path)
  failIfCostAccountMissing(status, code, route)
  if (policy === 'execution' && status === 400 && code === 'MODEL_CONFIG_INVALID') {
    if (isModelSubmission(route)) throw new ModelConfigRejected()
    accessFail('MODEL_CONFIG_UNAVAILABLE', '模型配置暂不可用', 503, 'model_config_unavailable')
  }
  const rule = code === undefined ? undefined : matchRule(status, code)
  if (rule !== undefined) accessFail(rule[3], rule[4], rule[2], rule[3].toLowerCase())
  failUnmappedRequest(status, code)
}

function scopesOf(config: ServiceJwtConfig, scope: GatewayScope): string {
  if ((scope as string) !== 'model.read' && (scope as string) !== 'model.execute') {
    throw new IdentityConfigError(
      'SERVICE_IDENTITY_SCOPE_FORBIDDEN',
      '业务服务身份禁止签发 model.admin 作用域',
      500,
    )
  }
  const configured = config.scope.split(/\s+/u).filter(Boolean)
  if (configured.includes('model.admin')) {
    throw new IdentityConfigError(
      'SERVICE_IDENTITY_SCOPE_FORBIDDEN',
      '业务服务身份配置禁止包含 model.admin',
      500,
    )
  }
  const scopes = new Set([...configured, scope])
  return [...scopes].join(' ')
}

export function modelRoute(platform: PlatformConfig, path: string, body?: unknown) {
  if (!path.startsWith(MP005_ROOT)) return { path, claims: {}, version: undefined }
  const version = platform.mp005Version
  if (version)
    return {
      path: MP005_V09_ROOT + path.slice(MP005_ROOT.length),
      claims: { mp005Version: version },
      version,
    }
  if (isRecord(body) && (legacyFields(body) || body.contractVersion === '0.9.0'))
    accessFail(
      'MODEL_GENERATION_COMBINATION_UNSUPPORTED',
      '当前中台版本不支持该生成参数组合',
      422,
      'model_version_unsupported',
    )
  return { path, claims: {}, version: MP005_LEGACY.version }
}

export function checkModelVersion(payload: unknown, version: string | undefined) {
  if (version && parseEnvelope(payload)?.contractVersion !== version) responseInvalid()
}

export class ModelGatewayTransport {
  constructor(
    private readonly platform: PlatformConfig,
    private readonly tokenConfig: ServiceJwtConfig | undefined,
    private readonly failurePolicy: FailurePolicy = 'validation',
  ) {}

  contextOf(caller: ModelGatewayCaller): {
    readonly config: ServiceJwtConfig
    readonly environment: string
  } {
    const config = this.tokenConfig
    if (!config || config.environment === undefined || config.environment.length === 0) {
      throw new IdentityConfigError(
        'SERVICE_IDENTITY_NOT_CONFIGURED',
        '业务服务身份未配置私钥或运行环境',
        503,
      )
    }
    if (caller.actorId.length === 0 || caller.ownerNamespace.length === 0) {
      accessFail('MODEL_ACCESS_DENIED', '无权使用该模型', 403, 'model_caller_invalid')
    }
    return { config, environment: config.environment }
  }

  identityHeaders(caller: ModelGatewayCaller, config: ServiceJwtConfig): Record<string, string> {
    return {
      'X-Tenant-ID': config.tenantId,
      'X-Namespace': caller.ownerNamespace,
      'X-Actor-ID': caller.actorId,
    }
  }

  credentialsFor(
    caller: ModelGatewayCaller,
    scope: GatewayScope,
    traceId: string,
    route: ReturnType<typeof modelRoute>,
  ): {
    readonly config: ServiceJwtConfig
    readonly environment: string
    readonly resolvedTrace: string
    readonly token: string
  } {
    const { config, environment } = this.contextOf(caller)
    const resolvedTrace = platformTraceId(traceId)
    const { token } = createServiceToken(config, {
      ownerNamespace: caller.ownerNamespace,
      actorId: caller.actorId,
      scope: scopesOf(config, scope),
      ...route.claims,
    })
    return { config, environment, resolvedTrace, token }
  }

  failUpstream(status: number, payload: unknown, route?: GatewayRoute): never {
    failModelUpstream(status, payload, this.failurePolicy, route)
  }

  streamFailure(code: string): { readonly code: string; readonly message: string } {
    if (this.failurePolicy === 'execution' && code === 'MODEL_CONFIG_INVALID') {
      return { code: 'MODEL_CONFIG_UNAVAILABLE', message: '模型配置暂不可用' }
    }
    const rule = FAILURE_RULES.find((item) => item[1] === code)
    return rule === undefined
      ? { code: 'PLATFORM_UNAVAILABLE', message: '中台服务不可用，请稍后重试' }
      : { code: rule[3], message: rule[4] }
  }

  async request(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    options: GatewayRequestOptions,
  ): Promise<RequestResult> {
    const route = modelRoute(this.platform, path, options.body)
    const { resolvedTrace, token } = this.credentialsFor(
      options.caller,
      options.scope,
      options.traceId,
      route,
    )
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Trace-Id': resolvedTrace,
    }
    if (path.startsWith(MP005_PATHS.invocations) && options.scope === 'model.execute')
      headers['X-MP005-Usage'] = 'token-detail-v1'
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    if (options.headers) Object.assign(headers, options.headers)
    let response: Response
    try {
      response = await fetch(`${this.platform.baseUrl}${route.path}`, {
        method,
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        redirect: 'error',
        signal: AbortSignal.timeout(platformRequestTimeoutMs(this.platform)),
      })
    } catch {
      accessFail('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'platform_unavailable')
    }
    let payload: unknown
    try {
      payload = await response.json()
    } catch {
      responseInvalid()
    }
    if (!response.ok) this.failUpstream(response.status, payload, { method, path })
    checkModelVersion(payload, route.version)
    return { status: response.status, payload }
  }
}
