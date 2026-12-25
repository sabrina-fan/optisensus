import { BookError } from './books/errors.js'
import type { ModelCapabilityView } from './mp-005-views.js'

function expired(profile: ModelCapabilityView, nowMs: number): boolean {
  const expiresAt = profile.authorization.expiresAt
  return expiresAt !== null && Date.parse(expiresAt) <= nowMs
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
  nowMs = Date.now(),
): ModelCapabilityView {
  const profile = profiles.find(
    (entry) => entry.profileKey === 'transcription-default' && entry.purpose === 'speech.transcribe',
  )
  if (profile === undefined || unavailable(profile, nowMs)) {
    throw new BookError('BOOK_SPEECH_FAILED', '配音对齐失败，请稍后重试。')
  }
  return profile
}
