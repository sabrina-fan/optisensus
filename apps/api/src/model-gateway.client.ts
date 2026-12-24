import { accessFail } from './access-policy.js'
import { IdentityConfigError, type ServiceJwtConfig } from './identity-config.js'
import {
  MP005_CONTRACT,
  MP005_PATHS,
  isRecord,
  platformTraceId,
  type ModelCapabilitiesQuery,
  type ModelInvocationInput,
} from './mp-005-contract.js'
import {
  parseCapabilitiesResponse,
  parseInvocationResponse,
  parseInvocationSubmitResponse,
  type ModelCapabilityView,
  type ModelInvocationSubmitResult,
  type ModelInvocationView,
} from './mp-005-views.js'
import type { PlatformConfig } from './platform-readiness.js'
import { createServiceToken } from './service-token.js'

export type ModelGatewayCaller = {
  readonly ownerNamespace: string
  readonly actorId: string
}

type GatewayScope = 'model.read' | 'model.execute'

type RequestOptions = {
  readonly scope: GatewayScope
  readonly caller: ModelGatewayCaller
  readonly traceId: string
  readonly body?: unknown
  readonly headers?: Record<string, string>
}

type RequestResult = { readonly status: number; readonly payload: unknown }

type FailureRule = readonly [
  status: number,
  platformCode: string,
  http: number,
  code: string,
  message: string,
]

const FAILURE_RULES: readonly FailureRule[] = [
  [400, 'INVALID_REQUEST', 400, 'INVALID_INPUT', '请求参数不合法'],
  [400, 'MODEL_INVALID_PARAMETERS', 400, 'MODEL_INVALID_PARAMETERS', '模型参数不合法'],
  [400, 'MODEL_PURPOSE_MISMATCH', 400, 'MODEL_PURPOSE_MISMATCH', '模型用途不匹配'],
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

function responseInvalid(): never {
  accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
}

function problemCode(payload: unknown): string | undefined {
  return isRecord(payload) && typeof payload.code === 'string' ? payload.code : undefined
}

function matchRule(status: number, code: string): FailureRule | undefined {
  return FAILURE_RULES.find((item) => item[0] === status && item[1] === code)
}

function upstreamFailure(status: number, payload: unknown): never {
  const code = problemCode(payload)
  const rule = code === undefined ? undefined : matchRule(status, code)
  if (rule !== undefined) accessFail(rule[3], rule[4], rule[2], rule[3].toLowerCase())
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

function scopesOf(config: ServiceJwtConfig, scope: GatewayScope): string {
  const scopes = new Set([...config.scope.split(/\s+/u), scope])
  scopes.delete('')
  return [...scopes].join(' ')
}

export class ModelGatewayClient {
  constructor(
    private readonly platform: PlatformConfig,
    private readonly tokenConfig: ServiceJwtConfig | undefined,
  ) {}

  private contextOf(caller: ModelGatewayCaller): {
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

  private identityHeaders(caller: ModelGatewayCaller, config: ServiceJwtConfig): Record<string, string> {
    return {
      'X-Tenant-ID': config.tenantId,
      'X-Namespace': caller.ownerNamespace,
      'X-Actor-ID': caller.actorId,
    }
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    options: RequestOptions,
  ): Promise<RequestResult> {
    const { config } = this.contextOf(options.caller)
    const traceId = platformTraceId(options.traceId)
    const { token } = createServiceToken(config, {
      ownerNamespace: options.caller.ownerNamespace,
      actorId: options.caller.actorId,
      scope: scopesOf(config, options.scope),
    })
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Trace-Id': traceId,
    }
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    if (options.headers) Object.assign(headers, options.headers)
    let response: Response
    try {
      response = await fetch(`${this.platform.baseUrl}${path}`, {
        method,
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        redirect: 'error',
        signal: AbortSignal.timeout(this.platform.timeoutMs),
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
    if (!response.ok) upstreamFailure(response.status, payload)
    return { status: response.status, payload }
  }

  async listCapabilities(
    caller: ModelGatewayCaller,
    query: ModelCapabilitiesQuery,
    traceId: string,
  ): Promise<ModelCapabilityView[]> {
    const search = query.purpose === undefined ? '' : `?purpose=${encodeURIComponent(query.purpose)}`
    const result = await this.request('GET', `${MP005_PATHS.capabilities}${search}`, {
      scope: 'model.read',
      caller,
      traceId,
    })
    const profiles = result.status === 200 ? parseCapabilitiesResponse(result.payload) : undefined
    if (profiles === undefined) responseInvalid()
    return profiles
  }

  async submitInvocation(
    caller: ModelGatewayCaller,
    input: ModelInvocationInput,
    traceId: string,
  ): Promise<ModelInvocationSubmitResult> {
    const context = this.contextOf(caller)
    const resolvedTrace = platformTraceId(traceId)
    const result = await this.request('POST', MP005_PATHS.invocations, {
      scope: 'model.execute',
      caller,
      traceId: resolvedTrace,
      body: {
        contractVersion: MP005_CONTRACT.version,
        context: {
          clientId: context.config.clientId,
          environment: context.environment,
          tenantId: context.config.tenantId,
          namespace: caller.ownerNamespace,
          actorId: caller.actorId,
          traceId: resolvedTrace,
        },
        purpose: input.purpose,
        profileKey: input.profileKey,
        idempotencyKey: input.idempotencyKey,
        parameters: input.parameters,
        input: input.input,
      },
    })
    const parsed = parseInvocationSubmitResponse(result.payload, result.status)
    if (parsed === undefined) responseInvalid()
    return parsed
  }

  async getInvocation(
    caller: ModelGatewayCaller,
    invocationId: string,
    traceId: string,
  ): Promise<ModelInvocationView> {
    const { config } = this.contextOf(caller)
    const result = await this.request('GET', MP005_PATHS.invocation(invocationId), {
      scope: 'model.execute',
      caller,
      traceId,
      headers: this.identityHeaders(caller, config),
    })
    const invocation = result.status === 200 ? parseInvocationResponse(result.payload) : undefined
    if (invocation === undefined) responseInvalid()
    return invocation
  }

  async cancelInvocation(
    caller: ModelGatewayCaller,
    invocationId: string,
    traceId: string,
  ): Promise<ModelInvocationView> {
    const { config } = this.contextOf(caller)
    const result = await this.request('POST', MP005_PATHS.cancel(invocationId), {
      scope: 'model.execute',
      caller,
      traceId,
      body: {},
      headers: this.identityHeaders(caller, config),
    })
    const invocation = result.status === 202 ? parseInvocationResponse(result.payload) : undefined
    if (invocation === undefined) responseInvalid()
    return invocation
  }
}
