import { Inject, Injectable } from '@nestjs/common'
import { accessFail, type AccessResult } from './access-policy.js'
import { IdentityService } from './identity.service.js'
import { ModelGatewayClient, type ModelGatewayCaller } from './model-gateway.client.js'
import {
  isEmptyActionBody,
  parseCapabilitiesQuery,
  parseInvocationBody,
  parseInvocationId,
  platformTraceId,
} from './mp-005-contract.js'
import { currentTraceId } from './observability-context.js'
import { resolveApiConfig } from './platform-readiness.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type ModelGatewayRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly cookieHeader: string | undefined
}

function invalidInput(): never {
  accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_input')
}

@Injectable()
export class ModelGatewayService {
  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  private async authorize(
    route: ModelGatewayRoute,
    action: string,
    writable: boolean,
  ): Promise<ModelGatewayCaller> {
    const authorized = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
      writable,
    )
    return { ownerNamespace: authorized.ownerNamespace, actorId: authorized.userId }
  }

  private client(): ModelGatewayClient {
    return new ModelGatewayClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private trace(): string {
    return platformTraceId(currentTraceId())
  }

  async capabilities(route: ModelGatewayRoute, query: unknown): Promise<AccessResult> {
    const caller = await this.authorize(route, 'models.capabilities', false)
    const parsed = parseCapabilitiesQuery(query)
    if (parsed === undefined) invalidInput()
    const profiles = await this.client().listCapabilities(caller, parsed, this.trace())
    return { status: 200, body: { status: 'ok', profiles } }
  }

  async submitInvocation(route: ModelGatewayRoute, body: unknown): Promise<AccessResult> {
    const caller = await this.authorize(route, 'models.invocations.submit', true)
    const parsed = parseInvocationBody(body)
    if (parsed === undefined) invalidInput()
    const result = await this.client().submitInvocation(caller, parsed, this.trace())
    return {
      status: result.replayed ? 200 : 202,
      body: { status: 'ok', replayed: result.replayed, invocation: result.invocation },
    }
  }

  async getInvocation(route: ModelGatewayRoute, invocationId: string): Promise<AccessResult> {
    const caller = await this.authorize(route, 'models.invocations.get', false)
    const id = parseInvocationId(invocationId)
    if (id === undefined) invalidInput()
    const invocation = await this.client().getInvocation(caller, id, this.trace())
    return { status: 200, body: { status: 'ok', invocation } }
  }

  async cancelInvocation(
    route: ModelGatewayRoute,
    invocationId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const caller = await this.authorize(route, 'models.invocations.cancel', true)
    const id = parseInvocationId(invocationId)
    if (id === undefined || !isEmptyActionBody(body)) invalidInput()
    const invocation = await this.client().cancelInvocation(caller, id, this.trace())
    return { status: 202, body: { status: 'ok', invocation } }
  }
}
