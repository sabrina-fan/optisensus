import { createHash } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AccessError } from '../access-policy.js'
import { IdentityService } from '../identity.service.js'
import { ModelGatewayClient } from '../model-gateway.client.js'
import { MP006_CONTRACT, platformTraceId } from '../mp-006-contract.js'
import type { SpeechSynthesisView } from '../mp-006-synthesis-views.js'
import type { ModelCapabilityView } from '../mp-005-views.js'
import { currentTraceId } from '../observability-context.js'
import type { PlatformCaller } from '../platform-assets.client.js'
import { policyFingerprintOf } from '../policy-fingerprint.ts'
import { resolveApiConfig } from '../platform-readiness.js'
import { SpeechGatewayClient } from '../speech-gateway.client.js'
import { PopostError } from './errors.ts'
import type { PopostHttpScope } from './types.ts'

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
  scope: PopostHttpScope
  text: string
  voice: string
  profileKey: string
  parameters: Record<string, unknown>
  idempotencyKey: string
}

function voiceUnavailable(): PopostError {
  return new PopostError('POPOST_VOICE_UNAVAILABLE', '音色不可用或未授权，未替换为系统语音')
}

function textDigestOf(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function profileUsable(profile: ModelCapabilityView, nowMs: number): boolean {
  const expiresAt = profile.authorization.expiresAt
  const expired = expiresAt !== null && Date.parse(expiresAt) <= nowMs
  return (
    profile.available &&
    profile.authorization.state === 'active' &&
    profile.authorization.authorized &&
    !expired
  )
}

function voiceAllowed(profile: ModelCapabilityView, voice: string): boolean {
  const schema = profile.parameters.voice
  if (schema?.type !== 'enum') return true
  return Array.isArray(schema.enum) ? schema.enum.includes(voice) : true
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

  private async synthesisCapability(input: SynthesizeInput, trace: string): Promise<ModelCapabilityView> {
    const client = new ModelGatewayClient(
      resolveApiConfig(process.env).platform,
      this.identity.serviceJwtConfig(),
    )
    const profiles = await client.listCapabilities(
      { ownerNamespace: input.caller.ownerNamespace, actorId: input.caller.actorId },
      { purpose: 'speech.synthesize' },
      trace,
    )
    const profile = profiles.find(
      (entry) => entry.profileKey === input.profileKey && entry.purpose === 'speech.synthesize',
    )
    if (profile === undefined) throw voiceUnavailable()
    if (!profileUsable(profile, Date.now())) throw voiceUnavailable()
    if (!voiceAllowed(profile, input.voice)) throw voiceUnavailable()
    return profile
  }

  private policyFingerprint(input: SynthesizeInput, capability: ModelCapabilityView): string {
    const textDigest = textDigestOf(input.text)
    return policyFingerprintOf({
      schema: { cache: 'popost-speech-synthesis-v1', contract: MP006_CONTRACT.version },
      scope: input.scope,
      media: { kind: 'text', sha256: textDigest, textLength: input.text.length },
      model: {
        purpose: capability.purpose,
        profileKey: capability.profileKey,
        provider: capability.provider,
        modelId: capability.modelId,
        configVersion: capability.configVersion,
        parametersSchema: capability.parameters,
        requestParameters: input.parameters,
      },
      voice: { key: input.voice, profileKey: input.profileKey },
      timeGranularity: {
        unit: 'millisecond',
        contract: MP006_CONTRACT.version,
        output: 'speech-audio',
      },
      authorizationBoundary: {
        action: 'popost.speech.synthesize',
        state: capability.authorization.state,
        authorized: capability.authorization.authorized,
        expiresAt: capability.authorization.expiresAt,
      },
      recipe: { id: 'speech-synthesis-v1', textDigest },
    })
  }

  async synthesize(input: SynthesizeInput): Promise<SpeechSynthesisView> {
    let synthesis: SpeechSynthesisView
    const trace = this.trace()
    try {
      const capability = await this.synthesisCapability(input, trace)
      const policy = this.policyFingerprint(input, capability)
      const idempotencyKey = `${input.idempotencyKey}-${policy.slice(0, 32)}`
      synthesis = await this.client().submitSynthesis(
        input.caller,
        {
          idempotencyKey,
          synthesis: { text: input.text, voice: input.voice },
          model: {
            purpose: 'speech.synthesize',
            profileKey: input.profileKey,
            parameters: input.parameters,
          },
        },
        trace,
      )
      synthesis = await this.waitForAudio(input.caller, synthesis)
    } catch (error) {
      throw mapSpeechError(error)
    }
    return synthesis
  }
}
