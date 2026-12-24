import type { ServiceJwtConfig } from './identity-config.js'
import {
  MP005_CONTRACT,
  MP005_PATHS,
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
import { ModelGatewayTransport, responseInvalid, type ModelGatewayCaller } from './model-gateway-http.js'
import type { PlatformConfig } from './platform-readiness.js'

export type { ModelGatewayCaller } from './model-gateway-http.js'

export class ModelGatewayClient {
  private readonly transport: ModelGatewayTransport

  constructor(platform: PlatformConfig, tokenConfig: ServiceJwtConfig | undefined) {
    this.transport = new ModelGatewayTransport(platform, tokenConfig)
  }

  async listCapabilities(
    caller: ModelGatewayCaller,
    query: ModelCapabilitiesQuery,
    traceId: string,
  ): Promise<ModelCapabilityView[]> {
    const search = query.purpose === undefined ? '' : `?purpose=${encodeURIComponent(query.purpose)}`
    const result = await this.transport.request('GET', `${MP005_PATHS.capabilities}${search}`, {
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
    const context = this.transport.contextOf(caller)
    const resolvedTrace = platformTraceId(traceId)
    const result = await this.transport.request('POST', MP005_PATHS.invocations, {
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
