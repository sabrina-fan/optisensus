import { digestOf } from './canonical.ts'
import type { SpeechOrders } from './speech-orders.ts'
import { createHash } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AccessError } from '../access-policy.js'
import { MP006_UNPINNED_VERSION, platformTraceId } from '../mp-006-contract.js'
import type { SpeechSynthesisView } from '../mp-006-synthesis-views.js'
import type { ModelCapabilityView } from '../mp-005-views.js'
import { currentTraceId } from '../observability-context.js'
import type { PlatformCaller } from '../platform-assets.client.js'
import { policyFingerprintOf } from '../policy-fingerprint.ts'
import { PlatformGatewayService, type SpeechGatewayApi } from '../platform-gateway.service.js'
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
  orders: SpeechOrders
  index: number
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
  constructor(@Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService) {}

  dubGateway(scope: PopostHttpScope) {
    return { model: this.gateway.forModel(scope, scope.userId), trace: this.trace() }
  }

  private trace(): string {
    return platformTraceId(currentTraceId())
  }

  private async waitForAudio(
    speech: Pick<SpeechGatewayApi, 'getSynthesis'>,
    caller: PlatformCaller,
    initial: SpeechSynthesisView,
  ): Promise<SpeechSynthesisView> {
    let current = initial
    for (let attempt = 0; attempt < POLL_ATTEMPTS && current.status === 'synthesizing'; attempt += 1) {
      await delay(POLL_DELAY_MS)
      current = await speech.getSynthesis(caller, current.synthesisId, this.trace())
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
    const profiles = await this.gateway.listCapabilities(
      input.scope,
      input.scope.userId,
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
      schema: { cache: 'popost-speech-synthesis-v1', contract: MP006_UNPINNED_VERSION },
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
        contract: MP006_UNPINNED_VERSION,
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

  private async order(input: SynthesizeInput, speech: SpeechGatewayApi, trace: string) {
    const capability = await this.synthesisCapability(input, trace)
    const { caller, orders, index } = input
    const content = {
      synthesis: { text: input.text, voice: input.voice },
      model: { purpose: 'speech.synthesize', profileKey: input.profileKey, parameters: input.parameters },
    }
    const requestHash = digestOf({ caller, content, key: input.idempotencyKey })
    const saved = orders.find(index)
    if (saved) {
      if (saved.requestHash !== requestHash)
        throw new PopostError('POPOST_RENDER_REQUEST_CONFLICT', '原旁白请求不匹配')
      if (saved.synthesisId) return speech.getSynthesis(caller, saved.synthesisId, trace)
      const found = await speech.lookupSynthesis(
        caller,
        { ...content, idempotencyKey: saved.idempotencyKey },
        trace,
      )
      await orders.save(index, { ...saved, synthesisId: found.synthesisId })
      return found
    }
    const policy = this.policyFingerprint(input, capability)
    const idempotencyKey = input.idempotencyKey + '-' + policy.slice(0, 32)
    const order = { idempotencyKey, requestHash }
    await orders.save(index, order)
    let view
    try {
      view = await speech.submitSynthesis(caller, { ...content, idempotencyKey }, trace)
    } catch (error) {
      // 明确拒绝受理的镜头允许在音色恢复后重新提交。
      if (error instanceof AccessError && error.code === 'SPEECH_VOICE_UNAVAILABLE')
        await orders.save(index, null)
      throw error
    }
    await orders.save(index, { ...order, synthesisId: view.synthesisId })
    return view
  }

  async synthesize(input: SynthesizeInput): Promise<SpeechSynthesisView> {
    const speech = this.gateway.forSpeech(input.scope, input.scope.userId)
    try {
      const synthesis = await this.order(input, speech, this.trace())
      return await this.waitForAudio(speech, input.caller, synthesis)
    } catch (error) {
      throw mapSpeechError(error)
    }
  }
}
