import { requiresVideoVersion } from './mp-005-video-controls.ts'
import { checkModelVoice } from './voice-clone-guard.js'
import { visibleModel } from './text-model-policy.js'
import { scopedVideoCatalog } from './jimeng-catalog.ts'
import { readModelCost, readModelQuote, type ModelCost, type ModelQuote } from './model-cost.js'
import { modelStreamIdle } from './model-stream-idle.js'
import { AccessError } from './access-policy.js'
import type { ServiceJwtConfig } from './identity-config.js'
import {
  MP005_CATALOG_ACCEPT,
  MP005_CONTRACT,
  MP005_LEGACY,
  MP005_PATHS,
  platformTraceId,
  type ModelCapabilitiesQuery,
  type ModelInvocationInput,
} from './mp-005-contract.js'
import {
  ModelStreamProtocolError,
  readPlatformModelStream,
  type ModelInvocationStream,
  type ModelInvocationStreamEvent,
} from './mp-005-stream.js'
import {
  parseCapabilitiesResponse,
  parseEnvelope,
  parseInvocationResponse,
  parseInvocationSubmitResponse,
  type ModelCapabilityView,
  type ModelInvocationSubmitResult,
  type ModelInvocationView,
} from './mp-005-views.js'
import { ModelGatewayTransport, responseInvalid, type ModelGatewayCaller } from './model-gateway-http.js'
import {
  UNIFIED_USAGE_PATHS,
  parseUnifiedUsage,
  parseUnifiedUsageDetail,
  type UnifiedUsageDetail,
  type UnifiedUsageView,
} from './unified-usage.js'
import { platformRequestTimeoutMs, type PlatformConfig } from './platform-readiness.js'

export type { ModelGatewayCaller } from './model-gateway-http.js'

type GatewayContext = {
  readonly config: ServiceJwtConfig
  readonly environment: string
}

function responseVersion(payload: unknown, input: ModelInvocationInput) {
  const version = parseEnvelope(payload)?.contractVersion
  if (
    typeof version !== 'string' ||
    (requiresVideoVersion(input.input) && version !== MP005_CONTRACT.version)
  )
    return responseInvalid()
  return version
}
function invocationPayload(
  context: GatewayContext,
  caller: ModelGatewayCaller,
  input: ModelInvocationInput,
  traceId: string,
): Record<string, unknown> {
  checkModelVoice(input)
  return {
    contractVersion: requiresVideoVersion(input.input) ? MP005_CONTRACT.version : MP005_LEGACY.version,
    context: {
      clientId: context.config.clientId,
      environment: context.environment,
      tenantId: context.config.tenantId,
      namespace: caller.ownerNamespace,
      actorId: caller.actorId,
      traceId,
    },
    ...(input.expectedPriceVersion !== undefined ? { expectedPriceVersion: input.expectedPriceVersion } : {}),
    ...(input.expectedModel ? { expectedModel: input.expectedModel } : {}),
    purpose: input.purpose,
    profileKey: input.profileKey,
    idempotencyKey: input.idempotencyKey,
    parameters: input.parameters,
    input: input.input,
  }
}

function streamHeaders(token: string, traceId: string): Record<string, string> {
  return {
    Accept: 'text/event-stream',
    'X-MP005-Usage': 'token-detail-v1',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'X-Trace-Id': traceId,
  }
}

function isEventStream(contentType: string): boolean {
  return /^text\/event-stream(?:\s*;|$)/iu.test(contentType)
}

export class ModelGatewayClient {
  private readonly transport: ModelGatewayTransport

  constructor(
    private readonly platform: PlatformConfig,
    tokenConfig: ServiceJwtConfig | undefined,
  ) {
    this.transport = new ModelGatewayTransport(platform, tokenConfig, 'execution')
  }

  async listCapabilities(
    caller: ModelGatewayCaller,
    query: ModelCapabilitiesQuery,
    traceId: string,
  ): Promise<ModelCapabilityView[]> {
    let search = query.purpose === undefined ? '' : `?purpose=${encodeURIComponent(query.purpose)}`
    if (query.purpose === 'media.generate' || query.purpose === 'video.generate')
      search += '&includeGeneration=true'
    const result = await this.transport.request('GET', `${MP005_PATHS.capabilities}${search}`, {
      scope: 'model.read',
      headers: { Accept: MP005_CATALOG_ACCEPT },
      caller,
      traceId,
    })
    const profiles = result.status === 200 ? parseCapabilitiesResponse(result.payload) : undefined
    if (profiles === undefined) responseInvalid()
    const { environment, config } = this.transport.contextOf(caller)
    return scopedVideoCatalog(
      profiles.filter(visibleModel),
      environment,
      config.tenantId,
      caller.ownerNamespace,
    )
  }

  async videoCapabilities(caller: ModelGatewayCaller, traceId: string) {
    const catalogs = await Promise.all(
      ['media.generate', 'video.generate'].map(async (purpose) => {
        const profiles = await this.listCapabilities(caller, { purpose }, traceId)
        return profiles.filter((p) => p.purpose === purpose)
      }),
    )
    // Project drafts use the profile key as their selector. Never guess between two purposes.
    const unique = new Map<string, ModelCapabilityView | null>()
    for (const profile of catalogs.flat()) {
      const key = profile.profileKey
      unique.set(key, unique.has(key) ? null : profile)
    }
    return [...unique.values()].filter(
      (p): p is ModelCapabilityView =>
        p !== null && (p.generation?.kinds.includes('video') ?? p.capabilities.includes('generation.video')),
    )
  }

  async submitInvocation(
    caller: ModelGatewayCaller,
    input: ModelInvocationInput,
    traceId: string,
  ): Promise<ModelInvocationSubmitResult> {
    const context = this.transport.contextOf(caller)
    const resolvedTrace = platformTraceId(traceId)
    const result = await this.transport.request('POST', MP005_PATHS.invocations, {
      scope: 'model.execute',
      caller,
      traceId: resolvedTrace,
      body: invocationPayload(context, caller, input, resolvedTrace),
    })
    responseVersion(result.payload, input)
    const parsed = parseInvocationSubmitResponse(result.payload, result.status)
    if (parsed === undefined) responseInvalid()
    return parsed
  }

  private async *streamEvents(
    body: ReadableStream<Uint8Array>,
    signal: AbortSignal | undefined,
    idle: ReturnType<typeof modelStreamIdle>,
  ): AsyncGenerator<ModelInvocationStreamEvent> {
    try {
      for await (const event of readPlatformModelStream(body)) {
        idle.signal.throwIfAborted()
        if (event.type === 'chunk') {
          yield {
            type: 'chunk',
            invocationId: event.invocationId,
            index: event.index,
            delta: event.delta,
          }
          continue
        }
        idle.abort()
        if (event.type === 'completed') {
          yield {
            type: 'completed',
            replayed: event.replayed,
            invocation: event.invocation,
          }
          return
        }
        yield { type: 'error', ...this.transport.streamFailure(event.code) }
        return
      }
      responseInvalid()
    } catch (error) {
      if (error instanceof AccessError) throw error
      if (error instanceof ModelStreamProtocolError) responseInvalid()
      if (signal?.aborted === true) throw error
      this.transport.failUpstream(503, null)
    } finally {
      idle.abort()
    }
  }

  private async streamResponseBody(
    response: Response,
    idle: ReturnType<typeof modelStreamIdle>,
  ): Promise<ReadableStream<Uint8Array>> {
    if (response.body === null) responseInvalid()
    const body = idle.watch(response.body)
    if (!response.ok) {
      let payloadError: unknown
      try {
        payloadError = await new Response(body).json()
      } catch (error) {
        if (idle.signal.aborted) throw error
        responseInvalid()
      }
      this.transport.failUpstream(response.status, payloadError, { method: 'POST', path: MP005_PATHS.stream })
    }
    if (!isEventStream(response.headers.get('content-type') ?? '')) responseInvalid()
    return body
  }

  async openStream(
    caller: ModelGatewayCaller,
    input: ModelInvocationInput,
    traceId: string,
    signal?: AbortSignal,
  ): Promise<ModelInvocationStream> {
    const { config, environment, resolvedTrace, token } = this.transport.credentialsFor(
      caller,
      'model.execute',
      traceId,
    )
    const idle = modelStreamIdle(platformRequestTimeoutMs(this.platform), signal)
    try {
      const response = await fetch(`${this.platform.baseUrl}${MP005_PATHS.stream}`, {
        method: 'POST',
        headers: streamHeaders(token, resolvedTrace),
        body: JSON.stringify(invocationPayload({ config, environment }, caller, input, resolvedTrace)),
        redirect: 'error',
        signal: idle.signal,
      })
      const body = await this.streamResponseBody(response, idle)
      return { events: idle.cancellable(this.streamEvents(body, signal, idle)), abort: idle.abort }
    } catch (error) {
      idle.abort()
      if (error instanceof AccessError) throw error
      if (signal?.aborted) throw error
      this.transport.failUpstream(503, null)
    }
  }

  async getInvocation(
    caller: ModelGatewayCaller,
    invocationId: string,
    traceId: string,
  ): Promise<ModelInvocationView> {
    const { config } = this.transport.contextOf(caller)
    const result = await this.transport.request('GET', MP005_PATHS.invocation(invocationId), {
      scope: 'model.execute',
      caller,
      traceId,
      headers: this.transport.identityHeaders(caller, config),
    })
    const invocation = result.status === 200 ? parseInvocationResponse(result.payload) : undefined
    if (invocation === undefined) responseInvalid()
    return invocation
  }

  async lookupInvocation(
    caller: ModelGatewayCaller,
    idempotencyKey: string,
    traceId: string,
  ): Promise<ModelInvocationView> {
    const { config } = this.transport.contextOf(caller)
    const path = `${MP005_PATHS.invocationLookup}?idempotencyKey=${encodeURIComponent(idempotencyKey)}`
    const result = await this.transport.request('GET', path, {
      scope: 'model.execute',
      caller,
      traceId,
      headers: this.transport.identityHeaders(caller, config),
    })
    const invocation = result.status === 200 ? parseInvocationResponse(result.payload) : undefined
    if (invocation === undefined) responseInvalid()
    return invocation
  }

  async getUsage(caller: ModelGatewayCaller, usageId: string, traceId: string): Promise<UnifiedUsageView> {
    const { config } = this.transport.contextOf(caller)
    const result = await this.transport.request('GET', UNIFIED_USAGE_PATHS.usage(usageId), {
      scope: 'model.read',
      caller,
      traceId,
      headers: this.transport.identityHeaders(caller, config),
    })
    const usage = result.status === 200 ? parseUnifiedUsage(result.payload) : undefined
    if (usage === undefined) responseInvalid()
    return usage
  }

  async quoteCost(
    caller: ModelGatewayCaller,
    input: ModelInvocationInput,
    traceId: string,
  ): Promise<ModelQuote> {
    const context = this.transport.contextOf(caller)
    const trace = platformTraceId(traceId)
    const result = await this.transport.request('POST', MP005_PATHS.costQuote, {
      scope: 'model.execute',
      caller,
      traceId: trace,
      body: invocationPayload(context, caller, input, trace),
    })
    if (result.status !== 200) return responseInvalid()
    return readModelQuote(result.payload, trace, responseVersion(result.payload, input))
  }

  async getUsageCost(caller: ModelGatewayCaller, usageId: string, traceId: string): Promise<ModelCost> {
    if (!usageId.trim() || usageId === '.' || usageId === '..') return responseInvalid()
    const { config } = this.transport.contextOf(caller)
    const result = await this.transport.request('GET', UNIFIED_USAGE_PATHS.usage(usageId) + '/cost', {
      scope: 'model.read',
      caller,
      traceId,
      headers: this.transport.identityHeaders(caller, config),
    })
    if (result.status !== 200) return responseInvalid()
    return readModelCost(result.payload, usageId)
  }

  async getUsageDetail(
    caller: ModelGatewayCaller,
    usageId: string,
    traceId: string,
  ): Promise<UnifiedUsageDetail> {
    const { config } = this.transport.contextOf(caller)
    const result = await this.transport.request('GET', UNIFIED_USAGE_PATHS.detail(usageId), {
      scope: 'model.read',
      caller,
      traceId,
      headers: this.transport.identityHeaders(caller, config),
    })
    const detail = result.status === 200 ? parseUnifiedUsageDetail(result.payload) : undefined
    if (detail === undefined) responseInvalid()
    return detail
  }

  async cancelInvocation(
    caller: ModelGatewayCaller,
    invocationId: string,
    traceId: string,
  ): Promise<ModelInvocationView> {
    const { config } = this.transport.contextOf(caller)
    const result = await this.transport.request('POST', MP005_PATHS.cancel(invocationId), {
      scope: 'model.execute',
      caller,
      traceId,
      body: {},
      headers: this.transport.identityHeaders(caller, config),
    })
    const invocation = result.status === 202 ? parseInvocationResponse(result.payload) : undefined
    if (invocation === undefined) responseInvalid()
    return invocation
  }
}
