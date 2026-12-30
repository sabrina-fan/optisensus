import { isRecord } from './mp-005-contract-base.js'
import { accessFail } from './access-policy.js'
import type { ModelInvocationInput } from './mp-005-contract.js'
import type { SpeechSynthesisRequest } from './mp-006-contract.js'

// 只标记项目授权后由服务端构造的对象。普通 JSON 和工作流不能携带此标记。
const authorized = new WeakSet<object>()
export function authorizedVoiceInput<T extends object>(input: T): T {
  authorized.add(input)
  return input
}

function reject(): never {
  accessFail('INVALID_INPUT', '声音复刻需要项目授权', 400, 'voice_project_required')
}
function cloneVoice(voice: unknown) {
  return typeof voice === 'string' && voice.startsWith('clone:')
}
export function checkModelVoice(request: ModelInvocationInput) {
  const { purpose, input, parameters } = request
  if (purpose === 'speech.enroll' && !authorized.has(input)) reject()
  if (purpose === 'speech.synthesize' && (usesClone(input) || usesClone(parameters))) reject()
}
function usesClone(input: Record<string, unknown>) {
  return cloneVoice(input.voice) || (isRecord(input.synthesis) && cloneVoice(input.synthesis.voice))
}
export function checkSpeechVoice({ model, synthesis, idempotencyKey }: SpeechSynthesisRequest) {
  if (authorized.has(synthesis)) return
  if (
    model.purpose === 'speech.enroll' ||
    cloneVoice(synthesis.voice) ||
    usesClone(model.parameters) ||
    /^vcs-[a-f0-9]{64}-[a-f0-9]{32}$/u.test(idempotencyKey)
  )
    reject()
}
