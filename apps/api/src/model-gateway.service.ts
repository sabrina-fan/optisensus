import { Inject, Injectable } from '@nestjs/common'
import { accessFail, type AccessResult } from './access-policy.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { IdentityService } from './identity.service.js'
import { ModelGatewayClient, type ModelGatewayCaller } from './model-gateway.client.js'
import {
  registerGeneratedArtifacts,
  submitGenerationWithLookup,
  type GeneratedRegistration,
  type RegistrationScope,
} from './model-gateway-generation.js'
import type { ModelRoute } from './model-route.js'
import {
  isEmptyActionBody,
  parseCapabilitiesQuery,
  parseDepthBody,
  parseGenerationBody,
  parseGenerationCollectQuery,
  parseInvocationBody,
  parseInvocationId,
  parseOcrBody,
  parseStreamingInvocationBody,
  platformTraceId,
} from './mp-005-contract.js'
import { parseDepthOutput, resolveDepthInput, type ModelDepthOutput } from './mp-005-depth.js'
import {
  effectiveGenerationCount,
  parseGenerationOutput,
  resolveGenerationInput,
  type ModelGenerationOutput,
} from './mp-005-generation.js'
import { preflightGeneration } from './mp-005-generation-preflight.js'
import { parseOcrOutput, resolveOcrInput, type ModelOcrOutput } from './mp-005-ocr.js'
import type { ModelInvocationStream } from './mp-005-stream.js'
import { currentTraceId } from './observability-context.js'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type ModelGatewayRoute = ModelRoute

export type ModelGatewayProjectRoute = ModelGatewayRoute & { readonly projectId: string }

function invalidInput(): never {
  accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_input')
}

function responseInvalid(): never {
  accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
}

@Injectable()
export class ModelGatewayService {
  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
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

  private platformAssets(): PlatformAssetsClient {
    return new PlatformAssetsClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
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

  async prepareInvocationStream(
    route: ModelGatewayRoute,
    body: unknown,
    signal: AbortSignal,
  ): Promise<ModelInvocationStream> {
    const caller = await this.authorize(route, 'models.invocations.stream', true)
    const parsed = parseStreamingInvocationBody(body)
    if (parsed === undefined) invalidInput()
    return this.client().openStream(caller, parsed, this.trace(), signal)
  }

  async ocrProjectSample(route: ModelGatewayProjectRoute, body: unknown): Promise<AccessResult> {
    const scope = await this.workbench.authorizeProjectScope(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
        action: 'models.invocations.ocr',
      },
      true,
    )
    const parsed = parseOcrBody(body)
    if (parsed === undefined) invalidInput()
    const store = await this.assets.store()
    const input = await resolveOcrInput(
      store,
      {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        projectId: scope.project.id,
      },
      parsed,
    )
    const caller: ModelGatewayCaller = {
      ownerNamespace: scope.ownerNamespace,
      actorId: scope.userId,
    }
    const result = await this.client().submitInvocation(
      caller,
      {
        purpose: parsed.purpose,
        profileKey: parsed.profileKey,
        idempotencyKey: parsed.idempotencyKey,
        parameters: parsed.parameters,
        input,
      },
      this.trace(),
    )
    let ocr: ModelOcrOutput | null = null
    if (result.invocation.status === 'succeeded') {
      const parsedOutput = parseOcrOutput(result.invocation.output, parsed.frameTimeMs)
      if (parsedOutput === undefined) responseInvalid()
      ocr = parsedOutput
    }
    return {
      status: result.replayed ? 200 : 202,
      body: { status: 'ok', replayed: result.replayed, invocation: result.invocation, ocr },
    }
  }

  async depthProjectSample(route: ModelGatewayProjectRoute, body: unknown): Promise<AccessResult> {
    const scope = await this.workbench.authorizeProjectScope(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
        action: 'models.invocations.depth',
      },
      true,
    )
    const parsed = parseDepthBody(body)
    if (parsed === undefined) invalidInput()
    const store = await this.assets.store()
    const input = await resolveDepthInput(
      store,
      {
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        projectId: scope.project.id,
      },
      parsed,
    )
    const caller: ModelGatewayCaller = {
      ownerNamespace: scope.ownerNamespace,
      actorId: scope.userId,
    }
    const result = await this.client().submitInvocation(
      caller,
      {
        purpose: parsed.purpose,
        profileKey: parsed.profileKey,
        idempotencyKey: parsed.idempotencyKey,
        parameters: parsed.parameters,
        input,
      },
      this.trace(),
    )
    let depth: ModelDepthOutput | null = null
    if (result.invocation.status === 'succeeded') {
      const parsedOutput = parseDepthOutput(result.invocation.output, input.depth)
      if (parsedOutput === undefined) responseInvalid()
      depth = parsedOutput
    }
    return {
      status: result.replayed ? 200 : 202,
      body: { status: 'ok', replayed: result.replayed, invocation: result.invocation, depth },
    }
  }

  async preflightProjectGeneration(route: ModelGatewayProjectRoute, body: unknown): Promise<AccessResult> {
    const scope = await this.workbench.authorizeProjectScope(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
        action: 'models.invocations.generate.preflight',
      },
      true,
    )
    const parsed = parseGenerationBody(body)
    if (parsed === undefined) invalidInput()
    const store = await this.assets.store()
    const registrationScope = {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      projectId: scope.project.id,
    }
    const resolved = await resolveGenerationInput(store, registrationScope, parsed)
    const caller: ModelGatewayCaller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
    const profiles = await this.client().listCapabilities(caller, { purpose: parsed.purpose }, this.trace())
    const profile = profiles.find((item) => item.profileKey === parsed.profileKey)
    if (profile === undefined)
      accessFail('MODEL_PROFILE_NOT_FOUND', '模型配置不存在', 404, 'model_profile_not_found')
    const mediaTypes = resolved.generation.references.map((reference) => reference.sample.mediaType)
    const outcome = preflightGeneration(profile, parsed, mediaTypes)
    if (!outcome.ok) {
      const { status, code, message } = outcome.failure
      accessFail(code, message, status, code.toLowerCase())
    }
    return { status: 200, body: { status: 'ok', preflight: outcome.plan } }
  }

  async generateProjectArtifacts(route: ModelGatewayProjectRoute, body: unknown): Promise<AccessResult> {
    const scope = await this.workbench.authorizeProjectScope(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
        action: 'models.invocations.generate',
      },
      true,
    )
    const parsed = parseGenerationBody(body)
    if (parsed === undefined) invalidInput()
    const store = await this.assets.store()
    const registrationScope: RegistrationScope = {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      projectId: scope.project.id,
    }
    const caller: ModelGatewayCaller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
    const result = await submitGenerationWithLookup(
      this.client(),
      caller,
      {
        purpose: parsed.purpose,
        profileKey: parsed.profileKey,
        idempotencyKey: parsed.idempotencyKey,
        parameters: parsed.parameters,
        input: await resolveGenerationInput(store, registrationScope, parsed),
      },
      this.trace(),
    )
    let generation: ModelGenerationOutput | null = null
    let registered: GeneratedRegistration[] = []
    if (result.invocation.status === 'succeeded') {
      const output = parseGenerationOutput(result.invocation.output, {
        kind: parsed.kind,
        count: effectiveGenerationCount(parsed),
      })
      if (output === undefined) responseInvalid()
      generation = output
      registered = await registerGeneratedArtifacts(
        store,
        this.platformAssets(),
        caller,
        registrationScope,
        output,
      )
    }
    return {
      status: result.replayed ? 200 : 202,
      body: {
        status: 'ok',
        replayed: result.replayed,
        invocation: result.invocation,
        generation,
        registered,
      },
    }
  }

  async collectGeneratedArtifacts(
    route: ModelGatewayProjectRoute,
    invocationId: string,
    query: unknown = {},
  ): Promise<AccessResult> {
    const scope = await this.workbench.authorizeProjectScope(
      {
        workspaceId: route.workspaceId,
        workbench: route.workbench,
        projectId: route.projectId,
        cookieHeader: route.cookieHeader,
        action: 'models.invocations.generate.collect',
      },
      true,
    )
    const expected = parseGenerationCollectQuery(query)
    if (expected === undefined) invalidInput()
    const id = parseInvocationId(invocationId)
    if (id === undefined) invalidInput()
    const caller: ModelGatewayCaller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
    const invocation = await this.client().getInvocation(caller, id, this.trace())
    let generation: ModelGenerationOutput | null = null
    let registered: GeneratedRegistration[] = []
    if (invocation.status === 'succeeded') {
      const output = parseGenerationOutput(invocation.output, expected)
      if (output === undefined) responseInvalid()
      const store = await this.assets.store()
      generation = output
      registered = await registerGeneratedArtifacts(
        store,
        this.platformAssets(),
        caller,
        { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, projectId: scope.project.id },
        output,
      )
    }
    return {
      status: 200,
      body: { status: 'ok', invocation, generation, registered },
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
