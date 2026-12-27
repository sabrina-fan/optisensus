import { BookError } from './books/errors.js'
import { bookTranscriptionParameters, type BookTranscriptionPolicy } from './book-transcription-policy.js'
import type { ModelCapabilityView } from './mp-005-views.js'
import type { ModelSelectionInput } from './model-selection.js'
import type { SpeechSubmitInput } from './mp-006-contract.js'

function bookSpeechModel(
  profile: ModelCapabilityView,
  defaults: Record<string, unknown>,
  policy: BookTranscriptionPolicy,
): { model: SpeechSubmitInput['model']; vocabulary: string | null } {
  const mapped = bookTranscriptionParameters(profile, defaults, policy)
  if (
    mapped === undefined ||
    Object.entries(profile.parameters).some(
      ([name, field]) =>
        field.required && field.default === undefined && !Object.hasOwn(mapped.parameters, name),
    )
  ) {
    throw new BookError('BOOK_SPEECH_FAILED', '配音转写档案参数不兼容。')
  }
  return {
    model: { purpose: profile.purpose, profileKey: profile.profileKey, parameters: mapped.parameters },
    vocabulary: mapped.vocabulary,
  }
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
  policy: BookTranscriptionPolicy,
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
  return { capability: profile, ...bookSpeechModel(profile, selection?.defaultParameters ?? {}, policy) }
}
