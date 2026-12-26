import { Inject, Injectable } from '@nestjs/common'
import { IdentityService } from './identity.service.js'
import { platformTraceId, type SpeechSubmitInput } from './mp-006-contract.js'
import type { SpeechTranscriptionView } from './mp-006-views.js'
import { currentTraceId } from './observability-context.js'
import { PlatformAssetsClient } from './platform-assets.client.js'
import { resolveApiConfig } from './platform-readiness.js'
import { PlatformGatewayService } from './platform-gateway.service.js'
import type { SpeechGatewayCaller } from './speech-gateway.client.js'
import type { ScriptPairingHttpScope } from './script-pairing-http-support.js'
import { ScriptPairingError } from './script-pairing/errors.js'

function transferUrlValid(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

@Injectable()
export class ScriptPairingPlatformService {
  constructor(
    @Inject(IdentityService) private readonly identity: IdentityService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
  ) {}

  callerOf(scope: ScriptPairingHttpScope): SpeechGatewayCaller {
    return { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  }

  traceId(): string {
    return platformTraceId(currentTraceId())
  }

  async transferGrant(
    caller: SpeechGatewayCaller,
    versionId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    const client = new PlatformAssetsClient(
      resolveApiConfig(process.env).platform,
      this.identity.serviceJwtConfig(),
    )
    const grant = await client.issueReadGrant(caller, versionId, 'transfer')
    if (
      grant.versionId !== versionId ||
      grant.purpose !== 'transfer' ||
      grant.method !== 'GET' ||
      grant.expiresAt.length === 0 ||
      !transferUrlValid(grant.url)
    ) {
      throw new ScriptPairingError('SCRIPT_PAIRING_PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
    }
    return { url: grant.url, expiresAt: grant.expiresAt }
  }

  submitTranscription(
    scope: ScriptPairingHttpScope,
    input: SpeechSubmitInput,
    traceId: string,
  ): Promise<SpeechTranscriptionView> {
    return this.gateway
      .forSpeech(scope, scope.userId)
      .submitTranscription(this.callerOf(scope), input, traceId)
  }

  getTranscription(
    scope: ScriptPairingHttpScope,
    transcriptionId: string,
    traceId: string,
  ): Promise<SpeechTranscriptionView> {
    return this.gateway
      .forSpeech(scope, scope.userId)
      .getTranscription(this.callerOf(scope), transcriptionId, traceId)
  }
}
