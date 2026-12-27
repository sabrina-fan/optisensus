import { alignmentTimeline, type VoiceTimeline } from './book-studio-voice-timeline.js'
import { casGet, casKeyOf, casPut } from './book-creation-cas.js'
import { bookScopeOf } from './book-http-support.js'
import type { BookStore } from './book-store.js'
import { bookTimelinePolicyFingerprint } from './book-studio-cache-policy.js'
import { TerminalTranscriptionError } from './book-studio-voice-request.js'
import type { BookStudioRuntime, LoadedStudio, ServiceScope } from './book-studio-runtime.js'
import type { StudioAudio, StudioDraft, StudioState, TimelineLike } from './books/studio.js'
import type { BookTranscriptionMode } from './book-transcription-policy.js'

type VoiceInput = {
  runtime: BookStudioRuntime
  store: BookStore
  scope: ServiceScope
  loaded: LoadedStudio
  draft: StudioDraft
  audio: StudioAudio
  mode: BookTranscriptionMode
}

type AutoVoiceInput = Omit<VoiceInput, 'mode'>

// 仅在确认终态后推进。轮次随工作室持久化，不能随临时缓存淘汰。
type VoiceState = StudioState & { speechAttempts?: Record<string, number> }

function cachedAlignment(bytes: Buffer, requestKey: string): TimelineLike | null {
  const { checksum, ...timeline } = JSON.parse(bytes.toString('utf8')) as VoiceTimeline & { checksum: string }
  if (checksum !== casKeyOf(requestKey, [JSON.stringify(timeline)])) return null
  return alignmentTimeline(timeline)
}

export function autoTimelineFor(input: AutoVoiceInput): Promise<TimelineLike> {
  return timelineFor({ ...input, mode: 'auto' })
}

export async function timelineFor(input: VoiceInput): Promise<TimelineLike> {
  const { runtime, store, scope, loaded, draft, audio, mode } = input
  const bookId = loaded.detail.book.id
  const policy = { mode, title: loaded.detail.book.title }
  const { capability, model, vocabulary } = await runtime.platform.transcriptionCapability(scope, policy)
  const fingerprint = bookTimelinePolicyFingerprint({
    scope,
    bookId,
    draftId: draft.id,
    audio,
    capability,
    model,
    transcription: { mode, vocabulary },
  })
  const key = casKeyOf('timeline:v4', [fingerprint, String(draft.revision), audio.id])
  const state: VoiceState = loaded.state
  const attempt = state.speechAttempts?.[key] ?? 0
  const requestKey = casKeyOf('book-speech', [key, String(attempt)])
  const cached = await casGet(key).catch(() => null)
  if (cached !== null) {
    try {
      const decoded = cachedAlignment(cached, requestKey)
      if (decoded !== null) return decoded
    } catch {
      // 缓存损坏时回源转写。
    }
  }
  try {
    const timeline = await runtime.platform.transcribe(scope, {
      model,
      versionId: audio.versionId,
      sha256: audio.sha256,
      byteSize: audio.byteSize,
      idempotencyKey: `book-speech-${requestKey}`,
    })
    const alignment = alignmentTimeline(timeline)
    if (!alignment) throw new TerminalTranscriptionError()
    const checksum = casKeyOf(requestKey, [JSON.stringify(timeline)])
    await casPut(key, Buffer.from(JSON.stringify({ ...timeline, checksum }))).catch(() => false)
    return alignment
  } catch (error) {
    if (error instanceof TerminalTranscriptionError) {
      const next: VoiceState = { ...state, speechAttempts: { ...state.speechAttempts, [key]: attempt + 1 } }
      await store.saveStudio(bookScopeOf(scope), bookId, loaded.version, next)
    }
    throw error
  }
}
