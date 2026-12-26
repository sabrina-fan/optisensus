import { BookError } from './books/errors.js'
import type { ModelCapabilityView } from './mp-005-views.js'
import { validateSelectionParameters, type ModelSelectionInput } from './model-selection.js'
import type { SpeechSubmitInput } from './mp-006-contract.js'

function bookSpeechModel(
  profile: ModelCapabilityView,
  defaults: Record<string, unknown>,
): SpeechSubmitInput['model'] {
  const fields = profile.parameters
  const parameters = validateSelectionParameters(profile, {
    ...(fields.language ? { language: 'zh' } : {}),
    ...(fields.punctuation ? { punctuation: true } : {}),
    ...defaults,
  })
  if (
    !parameters ||
    Object.entries(fields).some(
      ([name, field]) => field.required && field.default === undefined && !Object.hasOwn(parameters, name),
    )
  ) {
    throw new BookError('BOOK_SPEECH_FAILED', '配音转写档案参数不兼容。')
  }
  return { purpose: profile.purpose, profileKey: profile.profileKey, parameters }
}

function expired(profile: ModelCapabilityView, nowMs: number): boolean {
  const expiresAt = profile.authorization.expiresAt
  return expiresAt !== null && !(Date.parse(expiresAt) > nowMs)
}

function unavailable(profile: ModelCapabilityView, nowMs: number): boolean {
  return (
    !profile.available ||
    profile.authorization.state !== 'active' ||
    !profile.authorization.authorized ||
    expired(profile, nowMs)
  )
}

export function requireTranscriptionCapability(
  profiles: readonly ModelCapabilityView[],
  selection: ModelSelectionInput | undefined,
  nowMs = Date.now(),
) {
  const speech = profiles.filter((entry) => entry.purpose === 'speech.transcribe')
  // 有显式选择时，失效必须拦截，不能隐式改用其他档案。
  const profile = selection
    ? speech.find((entry) => entry.profileKey === selection.profileKey)
    : (speech.find((entry) => entry.profileKey === 'bailian-file-transcription') ??
      speech.find((entry) => entry.profileKey === 'transcription-default'))
  if (profile === undefined || unavailable(profile, nowMs)) {
    throw new BookError('BOOK_SPEECH_FAILED', '配音对齐失败，请稍后重试。')
  }
  return { capability: profile, model: bookSpeechModel(profile, selection?.defaultParameters ?? {}) }
}
