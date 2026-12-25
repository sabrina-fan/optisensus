import { Inject, Injectable } from '@nestjs/common'
import { accessFail, type AccessResult } from './access-policy.js'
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
} from './mp-006-contract.js'
import { currentTraceId } from './observability-context.js'
import { resolveApiConfig } from './platform-readiness.js'
import { SpeechGatewayClient, type SpeechGatewayCaller } from './speech-gateway.client.js'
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
    @Inject(IdentityService) private readonly identity: IdentityService,
  ) {}

  private async authorize(
    route: SpeechGatewayRoute,
    action: string,
    writable: boolean,
  ): Promise<SpeechGatewayCaller> {
    const authorized = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
      writable,
    )
    return { ownerNamespace: authorized.ownerNamespace, actorId: authorized.userId }
  }

  private client(): SpeechGatewayClient {
    return new SpeechGatewayClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private trace(): string {
    return platformTraceId(currentTraceId())
  }

  async submitTranscription(route: SpeechGatewayRoute, body: unknown): Promise<AccessResult> {
    const caller = await this.authorize(route, 'speech.transcriptions.submit', true)
    const parsed = parseSpeechSubmitBody(body)
    if (parsed === undefined) invalidInput()
    const transcription = await this.client().submitTranscription(caller, parsed, this.trace())
    return { status: 202, body: { status: 'ok', transcription } }
  }

  async getTranscription(route: SpeechGatewayRoute, transcriptionId: string): Promise<AccessResult> {
    const caller = await this.authorize(route, 'speech.transcriptions.get', false)
    const id = parseTranscriptionId(transcriptionId)
    if (id === undefined) invalidInput()
    const transcription = await this.client().getTranscription(caller, id, this.trace())
    return { status: 200, body: { status: 'ok', transcription } }
  }

  async cancelTranscription(
    route: SpeechGatewayRoute,
    transcriptionId: string,
    body: unknown,
  ): Promise<AccessResult> {
    const caller = await this.authorize(route, 'speech.transcriptions.cancel', true)
    const id = parseTranscriptionId(transcriptionId)
    if (id === undefined || !isEmptySpeechActionBody(body)) invalidInput()
    const transcription = await this.client().cancelTranscription(caller, id, this.trace())
    return { status: 200, body: { status: 'ok', transcription } }
  }

  async submitAnalysis(route: SpeechGatewayRoute, body: unknown): Promise<AccessResult> {
    const caller = await this.authorize(route, 'speech.analyses.submit', true)
    const parsed = parseSpeechAnalysisBody(body)
    if (parsed === undefined) invalidInput()
    const analysis = await this.client().submitAnalysis(caller, parsed, this.trace())
    return { status: 202, body: { status: 'ok', analysis } }
  }

  async getAnalysis(route: SpeechGatewayRoute, analysisId: string): Promise<AccessResult> {
    const caller = await this.authorize(route, 'speech.analyses.get', false)
    const id = parseAnalysisId(analysisId)
    if (id === undefined) invalidInput()
    const analysis = await this.client().getAnalysis(caller, id, this.trace())
    return { status: 200, body: { status: 'ok', analysis } }
  }

  async cancelAnalysis(route: SpeechGatewayRoute, analysisId: string, body: unknown): Promise<AccessResult> {
    const caller = await this.authorize(route, 'speech.analyses.cancel', true)
    const id = parseAnalysisId(analysisId)
    if (id === undefined || !isEmptySpeechActionBody(body)) invalidInput()
    const analysis = await this.client().cancelAnalysis(caller, id, this.trace())
    return { status: 200, body: { status: 'ok', analysis } }
  }

  async submitSynthesis(route: SpeechGatewayRoute, body: unknown): Promise<AccessResult> {
    const caller = await this.authorize(route, 'speech.syntheses.submit', true)
    const parsed = parseSpeechSynthesisBody(body)
    if (parsed === undefined) invalidInput()
    const synthesis = await this.client().submitSynthesis(caller, parsed, this.trace())
    return { status: 202, body: { status: 'ok', synthesis } }
  }

  async getSynthesis(route: SpeechGatewayRoute, synthesisId: string): Promise<AccessResult> {
    const caller = await this.authorize(route, 'speech.syntheses.get', false)
    const id = parseSynthesisId(synthesisId)
    if (id === undefined) invalidInput()
    const synthesis = await this.client().getSynthesis(caller, id, this.trace())
    return { status: 200, body: { status: 'ok', synthesis } }
  }
}
