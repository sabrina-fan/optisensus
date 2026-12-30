import { SpeechGatewayClient } from './speech-gateway.client.js'
import { ModelGatewayClient } from './model-gateway.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { IdentityService } from './identity.service.js'
import { TaskDatabaseService } from './task-database.service.js'
import { checkSpeechVoice } from './voice-clone-guard.js'
import { executeVoiceClone } from './voice-clone-project.js'
import { parseVoiceClone } from './voice-clone-contract.js'
import { Inject, Injectable } from '@nestjs/common'
import { accessFail, type AccessResult } from './access-policy.js'
import { BudgetedCallService, type BudgetedCallHandle } from './budgeted-call.service.js'
import {
  authorizeProjectCall,
  authorizeModelCall,
  logBudgetReconcileFailure,
  type AuthorizedModelCall,
} from './model-gateway-budget.js'
import { PlatformGatewayService } from './platform-gateway.service.js'
import {
  isEmptySpeechActionBody,
  parseAnalysisId,
  parseSpeechAnalysisBody,
  parseSpeechSubmitBody,
  parseSpeechSynthesisBody,
  parseSynthesisId,
  parseTranscriptionId,
  platformTraceId,
} from './mp-006-contract.js'
import { currentTraceId } from './observability-context.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

export type SpeechGatewayRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly cookieHeader: string | undefined
}

function invalidInput(): never {
  accessFail('INVALID_INPUT', '请求参数不合法', 400, 'invalid_input')
}

@Injectable()
export class SpeechGatewayService {
  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
    @Inject(BudgetedCallService) private readonly budgeted: BudgetedCallService,
  ) {}

  @Inject(AssetDatabaseService) private readonly assets!: AssetDatabaseService
  @Inject(TaskDatabaseService) private readonly tasks!: TaskDatabaseService
  @Inject(IdentityService) private readonly identity!: IdentityService

  async voiceClone(
    route: SpeechGatewayRoute & { projectId: string },
    action: string,
    body: unknown,
    query: unknown,
  ): Promise<AccessResult> {
    if (action === 'preview' && !isEmptySpeechActionBody(query)) invalidInput()
    const command = parseVoiceClone(action, body)
    const authorize = async () =>
      (await authorizeProjectCall(this.workbench, route, 'speech.voice-clones.' + command.action)).call
    const call = await authorize()
    const platform = resolveApiConfig(process.env).platform
    const credentials = this.identity.serviceJwtConfig()
    return executeVoiceClone(
      {
        call,
        assets: await this.assets.store(),
        store: await this.tasks.store(),
        identity: this.identity,
        client: new ModelGatewayClient(platform, credentials),
        previewReader: () => new SpeechGatewayClient(platform, credentials),
        authorize,
        budgeted: this.budgeted,
        speech: this.client(call),
      },
      command,
    )
  }

  private authorize(route: SpeechGatewayRoute, action: string, writable: boolean) {
    return authorizeModelCall(this.workbench, route, action, writable)
  }

  private client(call: AuthorizedModelCall) {
    return this.gateway.forSpeech(
      call.scope,
      call.userId,
      (handle, error) => this.handleSubmitError(handle, error),
      call.canWrite,
    )
  }

  private async handleSubmitError(handle: BudgetedCallHandle, error: unknown): Promise<never> {
    try {
      await this.budgeted.handleError(handle, error)
    } catch (budgetError) {
      logBudgetReconcileFailure('budget.speech_error_reconcile_failed', budgetError)
    }
    throw error
  }

  async submitTranscription(route: SpeechGatewayRoute, body: unknown): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.transcriptions.submit', true)
    const parsed = parseSpeechSubmitBody(body)
    if (parsed === undefined) invalidInput()
    const transcription = await this.client(call).submitTranscription(
      call.caller,
      parsed,
      platformTraceId(currentTraceId()),
    )
    return { status: 202, body: { status: 'ok', transcription } }
  }

  async getTranscription(route: SpeechGatewayRoute, transcriptionId: string): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.transcriptions.get', false)
    const id = parseTranscriptionId(transcriptionId)
    if (id === undefined) invalidInput()
    const transcription = await this.client(call).getTranscription(
      call.caller,
      id,
      platformTraceId(currentTraceId()),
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
    const transcription = await this.client(call).cancelTranscription(
      call.caller,
      id,
      platformTraceId(currentTraceId()),
    )
    return { status: 200, body: { status: 'ok', transcription } }
  }

  async submitAnalysis(route: SpeechGatewayRoute, body: unknown): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.analyses.submit', true)
    const parsed = parseSpeechAnalysisBody(body)
    if (parsed === undefined) invalidInput()
    const analysis = await this.client(call).submitAnalysis(
      call.caller,
      parsed,
      platformTraceId(currentTraceId()),
    )
    return { status: 202, body: { status: 'ok', analysis } }
  }

  async getAnalysis(route: SpeechGatewayRoute, analysisId: string): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.analyses.get', false)
    const id = parseAnalysisId(analysisId)
    if (id === undefined) invalidInput()
    const analysis = await this.client(call).getAnalysis(call.caller, id, platformTraceId(currentTraceId()))
    return { status: 200, body: { status: 'ok', analysis } }
  }

  async cancelAnalysis(route: SpeechGatewayRoute, analysisId: string, body: unknown): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.analyses.cancel', true)
    const id = parseAnalysisId(analysisId)
    if (id === undefined || !isEmptySpeechActionBody(body)) invalidInput()
    const analysis = await this.client(call).cancelAnalysis(
      call.caller,
      id,
      platformTraceId(currentTraceId()),
    )
    return { status: 200, body: { status: 'ok', analysis } }
  }

  async submitSynthesis(route: SpeechGatewayRoute, body: unknown): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.syntheses.submit', true)
    const parsed = parseSpeechSynthesisBody(body)
    if (parsed === undefined) invalidInput()
    checkSpeechVoice(parsed)
    const synthesis = await this.client(call).submitSynthesis(
      call.caller,
      parsed,
      platformTraceId(currentTraceId()),
    )
    return { status: 202, body: { status: 'ok', synthesis } }
  }

  async getSynthesis(route: SpeechGatewayRoute, synthesisId: string): Promise<AccessResult> {
    const call = await this.authorize(route, 'speech.syntheses.get', false)
    const id = parseSynthesisId(synthesisId)
    if (id === undefined) invalidInput()
    const synthesis = await this.client(call).getSynthesis(call.caller, id, platformTraceId(currentTraceId()))
    if (synthesis.voice.startsWith('clone:'))
      accessFail('SPEECH_ACCESS_DENIED', '请从原项目查回声音复刻任务', 403, 'voice_project_required')
    return { status: 200, body: { status: 'ok', synthesis } }
  }
}
