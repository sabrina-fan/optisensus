import { submitProjectGeneration } from './model-gateway-project-generation.js'
import { hasExactKeys, isRecord } from './mp-005-contract-base.ts'
import { Inject, Injectable } from '@nestjs/common'
import { accessFail, type AccessResult } from './access-policy.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { BudgetedCallService } from './budgeted-call.service.js'
import { PlatformGatewayService } from './platform-gateway.service.js'
import { IdentityService } from './identity.service.js'
import {
  prepareBudgetedStream,
  authorizeModelCall,
  authorizeProjectCall,
  createPlatformAssets,
  detailReader,
  logBudgetReconcileFailure,
  modelTrace,
  reconcileReadSafe,
  registrationScopeOf,
  runBudgetedModelCall,
  type ModelCallContext,
  type AuthorizedModelCall,
} from './model-gateway-budget.ts'
import { recoverImageOrder } from './model-gateway-image-recovery.js'
import type { BudgetedOrderRecovery } from './model-gateway-order.js'
import { ModelGatewayClient } from './model-gateway.client.js'
import { registerGeneratedArtifacts, type GeneratedRegistration } from './model-gateway-generation.js'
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
  type ModelInvocationInput,
} from './mp-005-contract.js'
import { parseDepthOutput, resolveDepthInput } from './mp-005-depth.js'
import {
  effectiveGenerationCount,
  parseGenerationOutput,
  resolveGenerationInput,
  type ModelGenerationOutput,
  type GenerationOutputExpectation,
} from './mp-005-generation.js'
import { requireDraft } from './mp-005-video-draft.js'
import { preflightGeneration } from './mp-005-generation-preflight.js'
import { projectVision } from './model-gateway-vision.js'
import { parseOcrOutput, resolveOcrInput } from './mp-005-ocr.js'
import type { ModelInvocationView, ModelInvocationSubmitResult } from './mp-005-views.js'
import type { AssetStore } from './asset-store.js'
import type { ModelInvocationStream } from './mp-005-stream.js'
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

function successfulOutput<T>(
  invocation: ModelInvocationView,
  parse: (output: unknown) => T | undefined,
): T | null {
  if (invocation.status !== 'succeeded') return null
  const output = parse(invocation.output)
  if (output === undefined) responseInvalid()
  return output
}

function submissionResponse(
  { replayed, invocation }: ModelInvocationSubmitResult,
  details: Record<string, unknown> = {},
): AccessResult {
  return { status: replayed ? 200 : 202, body: { status: 'ok', replayed, invocation, ...details } }
}

@Injectable()
export class ModelGatewayService {
  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(BudgetedCallService) private readonly budgeted: BudgetedCallService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
  ) {}

  private modelClient(): ModelGatewayClient {
    return new ModelGatewayClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private runSubmission(
    context: ModelCallContext,
    {
      purpose,
      profileKey,
      idempotencyKey,
    }: Pick<ModelInvocationInput, 'purpose' | 'profileKey' | 'idempotencyKey'>,
    execute: (client: ModelGatewayClient, trace: string) => Promise<ModelInvocationSubmitResult>,
  ) {
    return runBudgetedModelCall({
      budgeted: this.budgeted,
      context,
      purpose,
      profileKey,
      idempotencyKey,
      openClient: () => this.modelClient(),
      trace: modelTrace(),
      execute,
    })
  }

  private submitSample(
    call: ModelCallContext,
    { purpose, profileKey, idempotencyKey, parameters }: Omit<ModelInvocationInput, 'input'>,
    input: ModelInvocationInput['input'],
  ) {
    return this.runSubmission(call, { purpose, profileKey, idempotencyKey }, (client, trace) =>
      client.submitInvocation(call.caller, { purpose, profileKey, idempotencyKey, parameters, input }, trace),
    )
  }

  private async readInvocation(
    call: AuthorizedModelCall,
    id: string,
    operation: 'getInvocation' | 'cancelInvocation',
  ) {
    const client = this.modelClient()
    const trace = modelTrace()
    const invocation = await client[operation](call.caller, id, trace)
    const reconcile = call.canWrite ? detailReader(client, call.caller, trace) : null
    await reconcileReadSafe(this.budgeted, call, id, invocation, reconcile)
    return invocation
  }

  async capabilities(route: ModelGatewayRoute, query: unknown): Promise<AccessResult> {
    const { caller } = await authorizeModelCall(this.workbench, route, 'models.capabilities', false)
    if (isRecord(query) && hasExactKeys(query, ['generation']) && query.generation === 'video') {
      if (route.workbench !== 'ic' && route.workbench !== 'cy') invalidInput()
      const profiles = await this.modelClient().videoCapabilities(caller, modelTrace())
      return { status: 200, body: { status: 'ok', profiles } }
    }
    const parsed = parseCapabilitiesQuery(query)
    if (parsed === undefined) invalidInput()
    const profiles = await this.modelClient().listCapabilities(caller, parsed, modelTrace())
    return { status: 200, body: { status: 'ok', profiles } }
  }

  async submitInvocation(route: ModelGatewayRoute, body: unknown): Promise<AccessResult> {
    const call = await authorizeModelCall(this.workbench, route, 'models.invocations.submit', true)
    const parsed = parseInvocationBody(body)
    if (parsed === undefined) invalidInput()
    const result = await this.runSubmission(call, parsed, (client, trace) =>
      client.submitInvocation(call.caller, parsed, trace),
    )
    return submissionResponse(result)
  }

  async prepareInvocationStream(
    route: ModelGatewayRoute,
    body: unknown,
    signal: AbortSignal,
  ): Promise<ModelInvocationStream> {
    const call = await authorizeModelCall(this.workbench, route, 'models.invocations.stream', true)
    const parsed = parseStreamingInvocationBody(body)
    if (parsed === undefined) invalidInput()
    const client = this.modelClient()
    const trace = modelTrace()
    const { handle, replay, priced } = await prepareBudgetedStream(this.budgeted, client, call, parsed, trace)
    if (replay) return replay
    let stream: ModelInvocationStream
    try {
      stream = await client.openStream(call.caller, priced, trace, signal)
    } catch (error) {
      try {
        await this.budgeted.handleError(handle, error)
      } catch (budgetError) {
        logBudgetReconcileFailure('budget.stream_error_reconcile_failed', budgetError)
      }
      throw error
    }
    return this.budgeted.wrapStream({
      handle,
      stream,
      readDetail: detailReader(client, call.caller, trace),
    })
  }

  async visionProjectSample(
    route: ModelGatewayProjectRoute,
    body: unknown,
    recover = false,
  ): Promise<AccessResult> {
    const { call } = await authorizeProjectCall(this.workbench, route, 'models.invocations.vision')
    return submissionResponse(
      await projectVision(await this.assets.store(), this.budgeted, this.modelClient(), call, {
        body,
        recover,
      }),
    )
  }

  async ocrProjectSample(route: ModelGatewayProjectRoute, body: unknown): Promise<AccessResult> {
    const { scope, call } = await authorizeProjectCall(this.workbench, route, 'models.invocations.ocr')
    const parsed = parseOcrBody(body)
    if (parsed === undefined) invalidInput()
    const store = await this.assets.store()
    const input = await resolveOcrInput(store, registrationScopeOf(scope), parsed)
    const result = await this.submitSample(call, parsed, input)
    return submissionResponse(result, {
      ocr: successfulOutput(result.invocation, (output) => parseOcrOutput(output, parsed.frameTimeMs)),
    })
  }

  async depthProjectSample(route: ModelGatewayProjectRoute, body: unknown): Promise<AccessResult> {
    const { scope, call } = await authorizeProjectCall(this.workbench, route, 'models.invocations.depth')
    const parsed = parseDepthBody(body)
    if (parsed === undefined) invalidInput()
    const store = await this.assets.store()
    const input = await resolveDepthInput(store, registrationScopeOf(scope), parsed)
    const result = await this.submitSample(call, parsed, input)
    return submissionResponse(result, {
      depth: successfulOutput(result.invocation, (output) => parseDepthOutput(output, input.depth)),
    })
  }

  async preflightProjectGeneration(route: ModelGatewayProjectRoute, body: unknown): Promise<AccessResult> {
    const { scope, call } = await authorizeProjectCall(
      this.workbench,
      route,
      'models.invocations.generate.preflight',
    )
    const parsed = parseGenerationBody(body)
    if (parsed === undefined) invalidInput()
    const store = await this.assets.store()
    const resolved = await resolveGenerationInput(store, registrationScopeOf(scope), parsed)
    const profiles = await this.modelClient().listCapabilities(
      call.caller,
      { purpose: parsed.purpose },
      modelTrace(),
    )
    const profile = profiles.find((item) => item.profileKey === parsed.profileKey)
    if (profile === undefined)
      accessFail('MODEL_PROFILE_NOT_FOUND', '模型配置不存在', 404, 'model_profile_not_found')
    const mediaTypes = resolved.generation.references.map((reference) => reference.sample.mediaType)
    const outcome = preflightGeneration(profile, parsed, mediaTypes)
    if (!outcome.ok) {
      const { status, code, message } = outcome.failure
      accessFail(code, message, status, code.toLowerCase())
    }
    await requireDraft(call, parsed, this.budgeted, this.modelClient())
    return { status: 200, body: { status: 'ok', preflight: outcome.plan } }
  }

  private async registerGeneration(
    invocation: ModelInvocationView,
    expected: GenerationOutputExpectation,
    call: ModelCallContext,
    source: 'submit' | 'recover' | 'collect',
    store: AssetStore,
  ): Promise<{ generation: ModelGenerationOutput | null; registered: GeneratedRegistration[] }> {
    const generation = successfulOutput(invocation, (output) => parseGenerationOutput(output, expected))
    const registered =
      generation === null
        ? []
        : await registerGeneratedArtifacts(
            store,
            createPlatformAssets(this.identity),
            call.caller,
            call.scope,
            generation,
          )
    await store.saveGenerationReceipt({
      owner: call,
      source,
      invocation,
      registered,
      kind: generation?.kind ?? expected.kind,
    })
    return { generation, registered }
  }

  async generateProjectArtifacts(route: ModelGatewayProjectRoute, body: unknown): Promise<AccessResult> {
    const { call } = await authorizeProjectCall(this.workbench, route, 'models.invocations.generate')
    const parsed = parseGenerationBody(body)
    if (parsed === undefined) invalidInput()
    const store = await this.assets.store()
    if (parsed.sourceDraft || parsed.shots) invalidInput()
    const result = await submitProjectGeneration(store, this.budgeted, this.modelClient(), call, parsed)
    const { generation, registered } = await this.registerGeneration(
      result.invocation,
      { kind: parsed.kind, count: effectiveGenerationCount(parsed) },
      call,
      'submit',
      store,
    )
    return submissionResponse(result, { generation, registered })
  }

  async recoverImage(route: ModelGatewayProjectRoute, body: unknown): Promise<AccessResult> {
    const { scope, call } = await authorizeProjectCall(
      this.workbench,
      route,
      'models.invocations.generate.collect',
    )
    const parsed = parseGenerationBody(body)
    if (
      call.scope.workbench !== 'ic' ||
      parsed?.purpose !== 'media.generate' ||
      parsed.kind !== 'image' ||
      parsed.count !== 1 ||
      !parsed.expectedModel ||
      parsed.workflow
    )
      invalidInput()
    const store = await this.assets.store()
    const registration = registrationScopeOf(scope)
    const input = await resolveGenerationInput(store, registration, parsed)
    const invocation = await recoverImageOrder(store, this.budgeted, this.modelClient(), call, {
      ...parsed,
      expectedModel: parsed.expectedModel,
      input,
    })
    const details = await this.registerGeneration(
      invocation,
      { kind: 'image', count: 1 },
      call,
      'recover',
      store,
    )
    return submissionResponse({ replayed: true, invocation }, details)
  }

  async collectGeneratedArtifacts(
    route: ModelGatewayProjectRoute,
    invocationId: string,
    query: unknown = {},
  ): Promise<AccessResult> {
    const { call } = await authorizeProjectCall(this.workbench, route, 'models.invocations.generate.collect')
    const expected = parseGenerationCollectQuery(query)
    if (expected === undefined) invalidInput()
    const id = parseInvocationId(invocationId)
    if (id === undefined) invalidInput()
    const invocation = await this.readInvocation(call, id, 'getInvocation')
    const { generation, registered } = await this.registerGeneration(
      invocation,
      expected,
      call,
      'collect',
      await this.assets.store(),
    )
    return { status: 200, body: { status: 'ok', invocation, generation, registered } }
  }

  async recoverOrder(
    route: ModelGatewayRoute & { readonly projectId?: string },
    projectScoped: boolean,
    input: Omit<BudgetedOrderRecovery, 'scope'>,
  ) {
    const call = projectScoped
      ? (
          await authorizeProjectCall(
            this.workbench,
            { ...route, projectId: route.projectId! },
            'models.invocations.get',
          )
        ).call
      : await authorizeModelCall(this.workbench, route, 'models.invocations.get', false)
    return this.gateway.recoverModelOrder(call.scope, { ...input, userId: call.userId })
  }

  async readProjectInvocation(route: ModelGatewayProjectRoute, invocationId: string, cancel: boolean) {
    const action = cancel ? 'models.invocations.cancel' : 'models.invocations.get'
    const { call } = await authorizeProjectCall(this.workbench, route, action)
    const id = parseInvocationId(invocationId)
    if (id === undefined) invalidInput()
    return this.readInvocation(call, id, cancel ? 'cancelInvocation' : 'getInvocation')
  }

  async getInvocation(route: ModelGatewayRoute, invocationId: string): Promise<AccessResult> {
    const call = await authorizeModelCall(this.workbench, route, 'models.invocations.get', false)
    const id = parseInvocationId(invocationId)
    if (id === undefined) invalidInput()
    const invocation = await this.readInvocation(call, id, 'getInvocation')
    return { status: 200, body: { status: 'ok', invocation } }
  }

  async cancelInvocation(
    route: ModelGatewayRoute,
    invocationId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const call = await authorizeModelCall(this.workbench, route, 'models.invocations.cancel', true)
    const id = parseInvocationId(invocationId)
    if (id === undefined || !isEmptyActionBody(body)) invalidInput()
    const invocation = await this.readInvocation(call, id, 'cancelInvocation')
    return { status: 202, body: { status: 'ok', invocation } }
  }
}
