import { Inject, Injectable } from '@nestjs/common'
import { AccessError } from '../access-policy.js'
import { IdentityService } from '../identity.service.js'
import { platformTraceId } from '../mp-006-contract.js'
import type { SpeechSynthesisView } from '../mp-006-synthesis-views.js'
import { currentTraceId } from '../observability-context.js'
import type { PlatformCaller } from '../platform-assets.client.js'
import { resolveApiConfig } from '../platform-readiness.js'
import { SpeechGatewayClient } from '../speech-gateway.client.js'
import { PopostError } from './errors.ts'

const POLL_ATTEMPTS = 40
const POLL_DELAY_MS = 100

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function mapSpeechError(error: unknown): PopostError {
  if (error instanceof PopostError) return error
  if (error instanceof AccessError) {
    if (error.code === 'SPEECH_VOICE_UNAVAILABLE') {
      return new PopostError('POPOST_VOICE_UNAVAILABLE', error.message)
    }
    if (error.code === 'PLATFORM_UNAVAILABLE' || error.code === 'SERVICE_IDENTITY_NOT_CONFIGURED') {
      return new PopostError('POPOST_SPEECH_FAILED', error.message)
    }
    return new PopostError('POPOST_SPEECH_FAILED', error.message || '授权语音合成失败，请稍后重试')
  }
  return new PopostError('POPOST_SPEECH_FAILED', '授权语音合成失败，请稍后重试')
}

export type SynthesizeInput = {
  caller: PlatformCaller
  text: string
  voice: string
  profileKey: string
  parameters: Record<string, unknown>
  idempotencyKey: string
}

@Injectable()
export class PopostSpeechService {
  constructor(@Inject(IdentityService) private readonly identity: IdentityService) {}

  private client(): SpeechGatewayClient {
    return new SpeechGatewayClient(resolveApiConfig(process.env).platform, this.identity.serviceJwtConfig())
  }

  private trace(): string {
    return platformTraceId(currentTraceId())
  }

  private async waitForAudio(
    caller: PlatformCaller,
    initial: SpeechSynthesisView,
  ): Promise<SpeechSynthesisView> {
    let current = initial
    for (let attempt = 0; attempt < POLL_ATTEMPTS && current.status === 'synthesizing'; attempt += 1) {
      await delay(POLL_DELAY_MS)
      current = await this.client().getSynthesis(caller, current.synthesisId, this.trace())
    }
    if (current.status === 'synthesizing') {
      throw new PopostError('POPOST_TIMEOUT', '授权语音合成等待超时，请稍后重试')
    }
    if (current.status !== 'succeeded' || current.audio === null) {
      throw new PopostError(
        'POPOST_SPEECH_FAILED',
        current.error?.code ? `授权语音合成失败：${current.error.code}` : '授权语音合成失败，请稍后重试',
      )
    }
    return current
  }

  async synthesize(input: SynthesizeInput): Promise<SpeechSynthesisView> {
    let synthesis: SpeechSynthesisView
    try {
      synthesis = await this.client().submitSynthesis(
        input.caller,
        {
          idempotencyKey: input.idempotencyKey,
          synthesis: { text: input.text, voice: input.voice },
          model: {
            purpose: 'speech.synthesize',
            profileKey: input.profileKey,
            parameters: input.parameters,
          },
        },
        this.trace(),
      )
      synthesis = await this.waitForAudio(input.caller, synthesis)
    } catch (error) {
      throw mapSpeechError(error)
    }
    return synthesis
  }
}
