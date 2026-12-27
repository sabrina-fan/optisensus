import type { SpeechGatewayApi } from '../platform-gateway-types.js'
import type { SpeechSynthesisRequest } from '../mp-006-contract.js'
import type { ArchiveServices } from './generation-audio-archive.js'
import { accessFail } from '../access-policy.js'
import { validateSelectionParameters } from '../model-selection.js'
import { verifySpeechOrder } from '../budgeted-call-speech.js'
import { platformTraceId, parseSpeechSynthesisBody } from '../mp-006-contract.js'
import type { GenerationInput, GenerationPlan } from './generation-types.js'
import { archiveAudio } from './generation-audio-archive.js'
import { fields, invalidMedia } from './media-fields.js'

type AudioRequest = Pick<GenerationInput['req'], 'scope' | 'key' | 'recovering'> & {
  services: ArchiveServices & {
    gateway: {
      forSpeech(
        scope: GenerationInput['req']['scope'],
        user: string,
      ): Pick<SpeechGatewayApi, 'submitSynthesis' | 'lookupSynthesis' | 'getSynthesis'>
    }
  }
}
export type AudioInput = Pick<GenerationInput, 'profile' | 'args' | 'references' | 'kind'> & {
  req: AudioRequest
}

function validatePrompt({ args, profile, references, kind }: AudioInput) {
  fields(args, ['prompt', 'title', 'sourceNodeIds', 'voice', 'instructions'])
  if (kind !== 'audio' || references.length || profile.purpose !== 'speech.synthesize') invalidMedia()
  if (/clone|design/iu.test(profile.modelId)) invalidMedia()
  if (typeof args.prompt !== 'string' || !args.prompt.trim()) invalidMedia()
  if (profile.modelId.toLowerCase() === 'glm-tts' && args.prompt.length > 1024) invalidMedia()
}

function validateParameters(profile: AudioInput['profile'], parameters: Record<string, unknown>) {
  if (!validateSelectionParameters(profile, parameters)) invalidMedia()
  for (const [key, field] of Object.entries(profile.parameters)) {
    if (field.required && field.default === undefined && !Object.hasOwn(parameters, key)) invalidMedia()
  }
}

export async function prepareAudio(input: AudioInput): Promise<GenerationPlan> {
  validatePrompt(input)
  const { req, args, profile } = input
  const schema = profile.parameters.voice
  if (schema?.type !== 'enum') invalidMedia()
  const voice = args.voice === undefined ? schema.default : args.voice
  const { instructions } = args
  if (instructions !== undefined && (typeof instructions !== 'string' || !instructions.trim())) invalidMedia()
  const parameters = instructions === undefined ? {} : { instructions }
  const rate = 1
  // 中台在调用模型时把音色和语速合入参数，传输仍只放在 synthesis。
  validateParameters(profile, { voice, ...parameters, ...(profile.parameters.rate ? { rate } : {}) })
  const request = parseSpeechSynthesisBody({
    idempotencyKey: req.key,
    synthesis: { text: args.prompt, voice, rate },
    model: {
      purpose: profile.purpose,
      profileKey: profile.profileKey,
      parameters,
      expectedModel: { modelId: profile.modelId, configVersion: profile.configVersion },
    },
  })
  if (!request) invalidMedia()
  return async () => {
    const view = await resolveOrder(req, request)
    const order = { taskId: view.synthesisId, usageId: view.usageId }
    if (view.status === 'failed') {
      const raw = view.error?.code
      const code =
        raw && /^(?:SPEECH_[A-Z0-9_]{1,64}|MODEL_CONFIG_CHANGED)$/u.test(raw) ? raw : 'SPEECH_FAILED'
      return { ...order, status: 'failed', code, artifacts: [] }
    }
    if (view.status !== 'succeeded') return { ...order, status: 'pending', artifacts: [] }
    if (!view.audio) return { ...order, status: 'failed', code: 'missing_audio', artifacts: [] }
    return { ...order, status: 'succeeded', artifacts: [await archiveAudio(req, view.audio)] }
  }
}

async function resolveOrder(req: AudioRequest, request: SpeechSynthesisRequest) {
  const { scope, services, recovering } = req
  const speech = services.gateway.forSpeech(scope, scope.userId)
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  const trace = platformTraceId(undefined)
  const first = recovering
    ? await speech.lookupSynthesis(caller, request, trace)
    : await speech.submitSynthesis(caller, request, trace)
  verifySpeechOrder([], first, undefined, request)
  let view = first
  if (recovering && first.status === 'synthesizing') {
    view = await speech.getSynthesis(caller, first.synthesisId, trace, request)
    verifySpeechOrder([], view, first.synthesisId, request)
    if (first.usageId && first.usageId !== view.usageId)
      accessFail('PLATFORM_RESPONSE_INVALID', '语音原单用量不符', 502, 'speech_order_mismatch')
    if (first.modelInvocationId && first.modelInvocationId !== view.modelInvocationId)
      accessFail('PLATFORM_RESPONSE_INVALID', '语音原单模型调用不符', 502, 'speech_order_mismatch')
  }
  return view
}
