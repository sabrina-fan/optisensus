import { accessFail } from './access-policy.js'
import { IdentityConfigError, type ServiceJwtConfig } from './identity-config.js'
import {
  MP006_CONTRACT,
  MP006_PATHS,
  isRecord,
  platformTraceId,
  type SpeechAnalysisSubmitInput,
  type SpeechSubmitInput,
  type SpeechSynthesisRequest,
} from './mp-006-contract.js'
import { parseAnalysisResponse, type SpeechAnalysisView } from './mp-006-analysis-views.js'
import {
  parseSynthesisResponse,
  parseTranscriptionResponse,
  type SpeechSynthesisView,
  type SpeechTranscriptionView,
  type SpeechSourceView,
} from './mp-006-views.js'
import { platformRequestTimeoutMs, type PlatformConfig } from './platform-readiness.js'
import { failPlatformContentTypeIfDenied } from './platform-upstream-failures.js'
import { createServiceToken } from './service-token.js'
import {
  UNIFIED_USAGE_PATHS,
  parseUnifiedUsage,
  parseUnifiedUsageDetail,
  type UnifiedUsageDetail,
  type UnifiedUsageView,
} from './unified-usage.js'

export type SpeechGatewayCaller = {
  readonly ownerNamespace: string
  readonly actorId: string
}

export type SpeechLookupInput = Omit<SpeechSubmitInput, 'source'> & {
  readonly source: { readonly readGrant: SpeechSourceView }
}

type GatewayScope = 'speech.read' | 'speech.execute'

type RequestOptions = {
  readonly scope: GatewayScope
  readonly caller: SpeechGatewayCaller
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
  [400, 'GRANT_EXPIRED', 400, 'SPEECH_SOURCE_EXPIRED', '音频读取授权已过期'],
  [400, 'MODEL_INVALID_PARAMETERS', 400, 'MODEL_INVALID_PARAMETERS', '模型参数不合法'],
  [400, 'MODEL_PURPOSE_MISMATCH', 400, 'MODEL_PURPOSE_MISMATCH', '模型用途不匹配'],
  [401, 'UNAUTHENTICATED', 503, 'SERVICE_IDENTITY_NOT_CONFIGURED', '业务服务身份未通过中台校验'],
  [403, 'FORBIDDEN', 403, 'SPEECH_ACCESS_DENIED', '无权访问语音转写'],
  [403, 'SPEECH_ACCESS_DENIED', 403, 'SPEECH_ACCESS_DENIED', '无权访问语音转写'],
  [403, 'USAGE_ACCESS_DENIED', 403, 'USAGE_ACCESS_DENIED', '无权访问用量记录'],
  [403, 'MODEL_ACCESS_DENIED', 403, 'MODEL_ACCESS_DENIED', '无权使用该模型'],
  [403, 'MODEL_PROFILE_DISABLED', 403, 'MODEL_PROFILE_DISABLED', '模型已停用'],
  [403, 'MODEL_AUTHORIZATION_REVOKED', 403, 'MODEL_AUTHORIZATION_REVOKED', '模型授权已撤销'],
  [403, 'MODEL_AUTHORIZATION_EXPIRED', 403, 'MODEL_AUTHORIZATION_EXPIRED', '模型授权已过期'],
  [403, 'MODEL_CREDENTIAL_MISSING', 403, 'MODEL_CREDENTIAL_MISSING', '模型凭据不可用'],
  [403, 'MODEL_CREDENTIAL_REVOKED', 403, 'MODEL_CREDENTIAL_REVOKED', '模型凭据已撤销'],
  [403, 'SPEECH_VOICE_UNAVAILABLE', 403, 'SPEECH_VOICE_UNAVAILABLE', '音色不可用或未授权，未替换为系统语音'],
  [404, 'SPEECH_NOT_FOUND', 404, 'SPEECH_NOT_FOUND', '转写任务不存在'],
  [404, 'USAGE_NOT_FOUND', 404, 'USAGE_NOT_FOUND', '用量记录不存在'],
  [404, 'SPEECH_SYNTHESIS_NOT_FOUND', 404, 'SPEECH_SYNTHESIS_NOT_FOUND', '合成任务不存在'],
  [404, 'MODEL_PROFILE_NOT_FOUND', 404, 'MODEL_PROFILE_NOT_FOUND', '模型配置不存在'],
  [409, 'SPEECH_IDEMPOTENCY_CONFLICT', 409, 'SPEECH_IDEMPOTENCY_CONFLICT', '幂等键对应不同请求'],
  [409, 'SPEECH_NOT_CANCELLABLE', 409, 'SPEECH_NOT_CANCELLABLE', '转写任务不可取消'],
  [409, 'SPEECH_CANCEL_UNSUPPORTED', 409, 'SPEECH_CANCEL_UNSUPPORTED', '模型供应商不支持取消'],
  [409, 'MODEL_PROFILE_NOT_PUBLISHED', 409, 'MODEL_PROFILE_NOT_PUBLISHED', '模型配置尚未发布'],
  [502, 'SPEECH_CANCEL_REJECTED', 502, 'SPEECH_CANCEL_REJECTED', '模型供应商拒绝了取消请求'],
  [502, 'SPEECH_CANCEL_FAILED', 502, 'SPEECH_CANCEL_FAILED', '取消转写失败，请稍后重试'],
  [503, 'SPEECH_NOT_CONFIGURED', 503, 'PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试'],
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

function scopesOf(config: ServiceJwtConfig, scope: GatewayScope): string {
  const scopes = new Set([...config.scope.split(/\s+/u), scope])
  scopes.delete('')
  return [...scopes].join(' ')
}

export class SpeechGatewayClient {
  constructor(
    private readonly platform: PlatformConfig,
    private readonly tokenConfig: ServiceJwtConfig | undefined,
  ) {}

  private contextOf(caller: SpeechGatewayCaller): {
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
      accessFail('SPEECH_ACCESS_DENIED', '无权访问语音转写', 403, 'speech_caller_invalid')
    }
    return { config, environment: config.environment }
  }

  private identityHeaders(caller: SpeechGatewayCaller, config: ServiceJwtConfig): Record<string, string> {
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
    if (!response.ok) upstreamFailure(response.status, payload)
    return { status: response.status, payload }
  }

  async submitTranscription(
    caller: SpeechGatewayCaller,
    input: SpeechSubmitInput,
    traceId: string,
  ): Promise<SpeechTranscriptionView> {
    return this.transcriptionRequest(caller, input, traceId, false)
  }

  async lookupTranscription(
    caller: SpeechGatewayCaller,
    input: SpeechLookupInput,
    traceId: string,
  ): Promise<SpeechTranscriptionView> {
    // 预算预检拒绝时传入的可能是完整提交，查单绝不转发临时授权。
    const { objectVersion, sha256, byteSize } = input.source.readGrant
    const source = { readGrant: { objectVersion, sha256, byteSize } }
    return this.transcriptionRequest(caller, { ...input, source }, traceId, true)
  }

  private async transcriptionRequest(
    caller: SpeechGatewayCaller,
    input: SpeechSubmitInput | SpeechLookupInput,
    traceId: string,
    lookup: boolean,
  ): Promise<SpeechTranscriptionView> {
    const context = this.contextOf(caller)
    const resolvedTrace = platformTraceId(traceId)
    const path = lookup ? MP006_PATHS.transcriptions + '/lookup' : MP006_PATHS.transcriptions
    const result = await this.request('POST', path, {
      scope: lookup ? 'speech.read' : 'speech.execute',
      caller,
      traceId: resolvedTrace,
      body: {
        ...input,
        contractVersion: MP006_CONTRACT.version,
        context: {
          clientId: context.config.clientId,
          environment: context.environment,
          tenantId: context.config.tenantId,
          namespace: caller.ownerNamespace,
          actorId: caller.actorId,
          traceId: resolvedTrace,
        },
      },
    })
    const transcription =
      result.status === (lookup ? 200 : 202) ? parseTranscriptionResponse(result.payload) : undefined
    if (transcription === undefined) responseInvalid()
    return transcription
  }

  async getTranscription(
    caller: SpeechGatewayCaller,
    transcriptionId: string,
    traceId: string,
  ): Promise<SpeechTranscriptionView> {
    const { config } = this.contextOf(caller)
    const result = await this.request('GET', MP006_PATHS.transcription(transcriptionId), {
      scope: 'speech.read',
      caller,
      traceId,
      headers: this.identityHeaders(caller, config),
    })
    const transcription = result.status === 200 ? parseTranscriptionResponse(result.payload) : undefined
    if (transcription === undefined) responseInvalid()
    return transcription
  }

  async cancelTranscription(
    caller: SpeechGatewayCaller,
    transcriptionId: string,
    traceId: string,
  ): Promise<SpeechTranscriptionView> {
    const { config } = this.contextOf(caller)
    const result = await this.request('POST', MP006_PATHS.cancel(transcriptionId), {
      scope: 'speech.execute',
      caller,
      traceId,
      body: {},
      headers: this.identityHeaders(caller, config),
    })
    const transcription = result.status === 200 ? parseTranscriptionResponse(result.payload) : undefined
    if (transcription === undefined) responseInvalid()
    return transcription
  }

  async submitAnalysis(
    caller: SpeechGatewayCaller,
    input: SpeechAnalysisSubmitInput,
    traceId: string,
  ): Promise<SpeechAnalysisView> {
    const context = this.contextOf(caller)
    const resolvedTrace = platformTraceId(traceId)
    const result = await this.request('POST', MP006_PATHS.analyses, {
      scope: 'speech.execute',
      caller,
      traceId: resolvedTrace,
      body: {
        contractVersion: MP006_CONTRACT.version,
        context: {
          clientId: context.config.clientId,
          environment: context.environment,
          tenantId: context.config.tenantId,
          namespace: caller.ownerNamespace,
          actorId: caller.actorId,
          traceId: resolvedTrace,
        },
        idempotencyKey: input.idempotencyKey,
        source: input.source,
        ...(input.normalization === undefined ? {} : { normalization: input.normalization }),
        model: input.model,
        ...(input.analysis === undefined ? {} : { analysis: input.analysis }),
      },
    })
    const analysis = result.status === 202 ? parseAnalysisResponse(result.payload) : undefined
    if (analysis === undefined) responseInvalid()
    return analysis
  }

  async getAnalysis(
    caller: SpeechGatewayCaller,
    analysisId: string,
    traceId: string,
  ): Promise<SpeechAnalysisView> {
    const { config } = this.contextOf(caller)
    const result = await this.request('GET', MP006_PATHS.analysis(analysisId), {
      scope: 'speech.read',
      caller,
      traceId,
      headers: this.identityHeaders(caller, config),
    })
    const analysis = result.status === 200 ? parseAnalysisResponse(result.payload) : undefined
    if (analysis === undefined) responseInvalid()
    return analysis
  }

  async cancelAnalysis(
    caller: SpeechGatewayCaller,
    analysisId: string,
    traceId: string,
  ): Promise<SpeechAnalysisView> {
    const { config } = this.contextOf(caller)
    const result = await this.request('POST', MP006_PATHS.analysisCancel(analysisId), {
      scope: 'speech.execute',
      caller,
      traceId,
      body: {},
      headers: this.identityHeaders(caller, config),
    })
    const analysis = result.status === 200 ? parseAnalysisResponse(result.payload) : undefined
    if (analysis === undefined) responseInvalid()
    return analysis
  }

  async submitSynthesis(
    caller: SpeechGatewayCaller,
    input: SpeechSynthesisRequest,
    traceId: string,
  ): Promise<SpeechSynthesisView> {
    const context = this.contextOf(caller)
    const resolvedTrace = platformTraceId(traceId)
    const result = await this.request('POST', MP006_PATHS.syntheses, {
      scope: 'speech.execute',
      caller,
      traceId: resolvedTrace,
      body: {
        contractVersion: MP006_CONTRACT.version,
        context: {
          clientId: context.config.clientId,
          environment: context.environment,
          tenantId: context.config.tenantId,
          namespace: caller.ownerNamespace,
          actorId: caller.actorId,
          traceId: resolvedTrace,
        },
        idempotencyKey: input.idempotencyKey,
        synthesis: input.synthesis,
        model: input.model,
      },
    })
    const synthesis = result.status === 202 ? parseSynthesisResponse(result.payload) : undefined
    if (synthesis === undefined) responseInvalid()
    return synthesis
  }

  async getSynthesis(
    caller: SpeechGatewayCaller,
    synthesisId: string,
    traceId: string,
  ): Promise<SpeechSynthesisView> {
    const { config } = this.contextOf(caller)
    const result = await this.request('GET', MP006_PATHS.synthesis(synthesisId), {
      scope: 'speech.read',
      caller,
      traceId,
      headers: this.identityHeaders(caller, config),
    })
    const synthesis = result.status === 200 ? parseSynthesisResponse(result.payload) : undefined
    if (synthesis === undefined) responseInvalid()
    return synthesis
  }
  async getUsage(caller: SpeechGatewayCaller, usageId: string, traceId: string): Promise<UnifiedUsageView> {
    const result = await this.request('GET', UNIFIED_USAGE_PATHS.usage(usageId), {
      scope: 'speech.read',
      caller,
      traceId,
      headers: this.identityHeaders(caller, this.contextOf(caller).config),
    })
    const usage = result.status === 200 ? parseUnifiedUsage(result.payload) : undefined
    if (usage === undefined) responseInvalid()
    return usage
  }

  async getUsageDetail(
    caller: SpeechGatewayCaller,
    usageId: string,
    traceId: string,
  ): Promise<UnifiedUsageDetail> {
    const result = await this.request('GET', UNIFIED_USAGE_PATHS.detail(usageId), {
      scope: 'speech.read',
      caller,
      traceId,
      headers: this.identityHeaders(caller, this.contextOf(caller).config),
    })
    const detail = result.status === 200 ? parseUnifiedUsageDetail(result.payload) : undefined
    if (detail === undefined) responseInvalid()
    return detail
  }
}
