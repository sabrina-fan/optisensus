import { accessFail } from './access-policy.js'
import { hasExactKeys, isRecord, matchesPattern, MP005_PATTERNS } from './mp-005-contract-base.js'
import { MP006_PATTERNS, parseSpeechSynthesisBody } from './mp-006-contract.js'
import { authorizedModelOf, uniqueModelProfile } from './model-gateway-budget.js'
import type { ModelCapabilityView } from './mp-005-views.js'

export const targetModel = 'cosyvoice-v3.5-plus'
export const maxQueries = 8
const base = ['assetId', 'versionId', 'enrollmentProfileKey']
function invalid(): never {
  accessFail('INVALID_INPUT', '声音复刻请求不合法', 400, 'invalid_input')
}
function key(value: unknown) {
  if (!matchesPattern(value, MP005_PATTERNS.profileKey)) invalid()
  return value
}
function synthesisFields(body: Record<string, unknown>) {
  if (!hasExactKeys(body, [...base, 'synthesisProfileKey', 'text', 'rate', 'idempotencyKey'])) invalid()
  const { text, rate, idempotencyKey } = body
  if (typeof text !== 'string' || !text.trim()) invalid()
  if (typeof rate !== 'number') invalid()
  if (!matchesPattern(idempotencyKey, MP006_PATTERNS.idempotencyKey)) invalid()
  return { text, rate, idempotencyKey, synthesisProfileKey: key(body.synthesisProfileKey) }
}
function revisionOf(body: Record<string, unknown>) {
  const n = body.expectedRevision
  if (
    !hasExactKeys(body, [...base, 'expectedRevision']) ||
    typeof n !== 'number' ||
    !Number.isInteger(n) ||
    n < 0 ||
    n > maxQueries
  )
    invalid()
  return n
}
function requireConsent(body: Record<string, unknown>) {
  if (!hasExactKeys(body, [...base, 'consent']) || body.consent !== true) invalid()
}
export function parseVoiceClone(action: string, body: unknown) {
  if (!isRecord(body)) invalid()
  const source = {
    assetId: key(body.assetId),
    versionId: key(body.versionId),
    enrollmentProfileKey: key(body.enrollmentProfileKey),
  }
  switch (action) {
    case 'create':
      requireConsent(body)
      return { ...source, action } as const
    case 'lookup':
      if (!hasExactKeys(body, base)) invalid()
      return { ...source, action } as const
    case 'refresh': {
      const n = revisionOf(body)
      return { ...source, action, expectedRevision: n } as const
    }
    case 'synthesize':
    case 'preview':
    case 'recover':
      return { ...source, action, ...synthesisFields(body) } as const
    default:
      return invalid()
  }
}
export type VoiceCommand = ReturnType<typeof parseVoiceClone>
function correctProfile(profile: ModelCapabilityView) {
  const { capabilities, parameters } = profile
  if (profile.purpose === 'speech.enroll')
    return capabilities.length === 1 && capabilities[0] === 'speech.enroll'
  return (
    capabilities.length === 2 &&
    capabilities.includes('speech.clone') &&
    capabilities.includes('audio.synthesize') &&
    parameters.voice?.type === 'string' &&
    !parameters.voice.enum &&
    parameters.rate?.type === 'number'
  )
}

export function voiceSynthesis(
  command: Extract<VoiceCommand, { text: string }>,
  model: ReturnType<typeof voiceModel>,
  idempotencyKey: string,
  invocationId: string,
) {
  const { text, rate } = command
  const request = parseSpeechSynthesisBody({
    idempotencyKey,
    model,
    synthesis: { text, rate, voice: 'clone:' + invocationId },
  })
  if (!request) invalid()
  return request
}
export function voiceModel(
  profiles: readonly ModelCapabilityView[],
  purpose: 'speech.enroll' | 'speech.synthesize',
  profileKey: string,
) {
  const p = uniqueModelProfile(profiles, { purpose, profileKey })
  if (!p || p.provider !== 'bailian' || authorizedModelOf(p) !== targetModel || !correctProfile(p))
    accessFail('MODEL_ACCESS_DENIED', '所选档案不支持声音复刻', 403, 'voice_profile_denied')
  return {
    purpose,
    profileKey,
    parameters: {},
    expectedModel: { modelId: targetModel, configVersion: p.configVersion },
  }
}
