import { Inject, Injectable } from '@nestjs/common'
import { accessFail, type AccessResult } from './access-policy.js'
import { BudgetedCallService, type BudgetedCallHandle } from './budgeted-call.service.js'
import {
  authorizedBudgetModel,
  authorizeModelCall,
  logBudgetReconcileFailure,
  type ModelCallContext,
} from './model-gateway-budget.ts'
import { IdentityService } from './identity.service.js'
import {
  isEmptySpeechActionBody,
  parseAnalysisId,
  parseSpeechAnalysisBody,
  parseSpeechSubmitBody,
  parseSpeechSynthesisBody,
  parseSynthesisId,
  parseTranscriptionId,
  platformTraceId,
  type SpeechSubmitInput,
} from './mp-006-contract.js'
import { currentTraceId } from './observability-context.js'
import { speechTerminal } from './platform-gateway-types.js'
import { resolveApiConfig } from './platform-readiness.js'
import { ModelGatewayClient } from './model-gateway.client.js'
import { SpeechGatewayClient } from './speech-gateway.client.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type SpeechGatewayRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly cookieHeader: string | undefined
}

function invalidInput(): never {
  accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_input')
}

type SpeechResult = { readonly usageId: string | null; readonly status: string }
type SpeechOperation<T> = (client: SpeechGatewayClient, trace: string) => Promise<T>

@Injectable()
export class SpeechGatewayService {
  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(BudgetedCallService) private readonly budgeted: BudgetedCallService,
  ) {}

  private authorize(route: SpeechGatewayRoute, action: string, writable: boolean) {
    return authorizeModelCall(this.workbench, route, action, writable)
  }

  private client(): SpeechGatewayClient {
    return new SpeechGatewayClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private trace(): string {
    return platformTraceId(currentTraceId())
  }

  private async handleSubmitError(handle: BudgetedCallHandle, error: unknown): Promise<never> {
    try {
      await this.budgeted.handleError(handle, error)
    } catch (budgetError) {
      logBudgetReconcileFailure('budget.speech_error_reconcile_failed', budgetError)
    }
    throw error
  }

  private async submitSpeech<T extends SpeechResult>(
    { scope, userId, caller }: ModelCallContext,
    request: Pick<SpeechSubmitInput, 'model' | 'idempotencyKey'>,
    submit: SpeechOperation<T>,
    terminal = speechTerminal,
  ): Promise<T> {
    const trace = this.trace()
    const handle = await this.budgeted.reserve({
      scope,
      userId,
      taskKind: 'speech',
      operation: request.model.purpose,
      resolveModel: () =>
        authorizedBudgetModel(
          new ModelGatewayClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig()),
          caller,
          request.model,
          trace,
        ),
      idempotencyKey: request.idempotencyKey,
    })
    const client = this.client()
    let result: T
    try {
      result = await submit(client, trace)
    } catch (error) {
      return this.handleSubmitError(handle, error)
    }
    await this.budgeted.finish(
      handle,
      { usageId: result.usageId, executionId: null },
      (id) => client.getUsageDetail(caller, id, trace),
      terminal(result.status),
    )
    return result
  }

  private async readSpeech<T extends SpeechResult>(
    { scope, caller }: ModelCallContext,
    read: SpeechOperation<T>,
    terminal = speechTerminal,
  ): Promise<T> {
    const client = this.client()
    const trace = this.trace()
    const result = await read(client, trace)
    try {
      await this.budgeted.reconcileByReference({
        scope,
        reference: { usageId: result.usageId, executionId: null },
        terminal: terminal(result.status),
        readDetail: (id) => client.getUsageDetail(caller, id, trace),
      })
    } catch (error) {
      logBudgetReconcileFailure('budget.speech_read_reconcile_failed', error)
    }
    return result
  }

  async submitTranscription(route: SpeechGatewayRoute, body: unknown): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.transcriptions.submit', true)
    const parsed = parseSpeechSubmitBody(body)
    if (parsed === undefined) invalidInput()
    const transcription = await this.submitSpeech(call, parsed, (client, trace) =>
      client.submitTranscription(call.caller, parsed, trace),
    )
    return { status: 202, body: { status: 'ok', transcription } }
  }

  async getTranscription(route: SpeechGatewayRoute, transcriptionId: string): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.transcriptions.get', false)
    const id = parseTranscriptionId(transcriptionId)
    if (id === undefined) invalidInput()
    const transcription = await this.readSpeech(call, (client, trace) =>
      client.getTranscription(call.caller, id, trace),
    )
    return { status: 200, body: { status: 'ok', transcription } }
  }

  async cancelTranscription(
    route: SpeechGatewayRoute,
    transcriptionId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.transcriptions.cancel', true)
    const id = parseTranscriptionId(transcriptionId)
    if (id === undefined || !isEmptySpeechActionBody(body)) invalidInput()
    const transcription = await this.readSpeech(call, (client, trace) =>
      client.cancelTranscription(call.caller, id, trace),
    )
    return { status: 200, body: { status: 'ok', transcription } }
  }

  async submitAnalysis(route: SpeechGatewayRoute, body: unknown): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.analyses.submit', true)
    const parsed = parseSpeechAnalysisBody(body)
    if (parsed === undefined) invalidInput()
    const analysis = await this.submitSpeech(call, parsed, (client, trace) =>
      client.submitAnalysis(call.caller, parsed, trace),
    )
    return { status: 202, body: { status: 'ok', analysis } }
  }

  async getAnalysis(route: SpeechGatewayRoute, analysisId: string): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.analyses.get', false)
    const id = parseAnalysisId(analysisId)
    if (id === undefined) invalidInput()
    const analysis = await this.readSpeech(call, (client, trace) =>
      client.getAnalysis(call.caller, id, trace),
    )
    return { status: 200, body: { status: 'ok', analysis } }
  }

  async cancelAnalysis(route: SpeechGatewayRoute, analysisId: string, body: unknown): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.analyses.cancel', true)
    const id = parseAnalysisId(analysisId)
    if (id === undefined || !isEmptySpeechActionBody(body)) invalidInput()
    const analysis = await this.readSpeech(call, (client, trace) =>
      client.cancelAnalysis(call.caller, id, trace),
    )
    return { status: 200, body: { status: 'ok', analysis } }
  }

  async submitSynthesis(route: SpeechGatewayRoute, body: unknown): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.syntheses.submit', true)
    const parsed = parseSpeechSynthesisBody(body)
    if (parsed === undefined) invalidInput()
    const synthesis = await this.submitSpeech(
      call,
      parsed,
      (client, trace) => client.submitSynthesis(call.caller, parsed, trace),
      () => true,
    )
    return { status: 202, body: { status: 'ok', synthesis } }
  }

  async getSynthesis(route: SpeechGatewayRoute, synthesisId: string): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.syntheses.get', false)
    const id = parseSynthesisId(synthesisId)
    if (id === undefined) invalidInput()
    const synthesis = await this.readSpeech(
      call,
      (client, trace) => client.getSynthesis(call.caller, id, trace),
      () => true,
    )
    return { status: 200, body: { status: 'ok', synthesis } }
  }
}
