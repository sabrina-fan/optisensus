import { verifyBookReferences } from './book-studio-reference-access.js'
import type { AccessResult } from './access-policy.js'
import { uploadBytes } from './book-http-support.js'
import { normalizedContentType } from './book-gateway-support.js'
import { BookError } from './books/errors.js'
import { parseStudioAudioQuery, parseStudioDraftPatch, parseStudioFileName } from './books/studio-policy.js'
import { randomHexId, type StudioAudio } from './books/studio.js'
import {
  MAX_AUDIO_SECONDS,
  MIN_AUDIO_SECONDS,
  audioUploadValid,
  buildStudioAudio,
} from './book-studio-audio-support.js'
import { applyAudioUpdate, applyDraftPatch, replaceDraftState } from './book-studio-draft-rules.js'
import type {
  BookStudioAudioPayload,
  BookStudioRoute,
  BookStudioRuntime,
  ServiceScope,
} from './book-studio-runtime.js'

export async function updateDraftOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  draftId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_update_draft', true, async (scope) => {
    runtime.requireBookId(bookId)
    const parsed = runtime.input(parseStudioDraftPatch(body))
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const index = runtime.draftIndex(loaded.state, draftId)
    const draft = loaded.state.drafts[index]!
    if (draft.revision !== parsed.revision) {
      throw new BookError('BOOK_DRAFT_REVISION_CONFLICT', '制作任务已更新，请刷新后操作。')
    }
    const updated = applyDraftPatch(draft, parsed.fields)
    updated.gallerySummary = (await verifyBookReferences(runtime, scope, updated)).summary
    const state = replaceDraftState(loaded.state, index, updated)
    const saved = await runtime.save(store, scope, loaded, state, new Date())
    runtime.audit(scope, 'book_studio_update_draft', bookId, {
      draftId,
      revision: updated.revision,
    })
    return runtime.respond(scope, saved)
  })
}

export async function uploadAudioOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  draftId: string,
  payload: BookStudioAudioPayload,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_audio', true, async (scope) => {
    runtime.requireBookId(bookId)
    const parsedQuery = runtime.input(parseStudioAudioQuery(payload.query))
    const bytes = uploadBytes(payload.body)
    const contentType = normalizedContentType(payload.contentTypeHeader ?? '')
    if (!audioUploadValid(bytes, contentType)) {
      throw new BookError('BOOK_AUDIO_INVALID', '读不到有效音轨，请换一个可播放的音频文件。')
    }
    const fileName = parseStudioFileName(payload.fileNameHeader, 'speech.wav')
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const index = runtime.draftIndex(loaded.state, draftId)
    const draft = loaded.state.drafts[index]!
    if (draft.revision !== parsedQuery.revision) {
      throw new BookError('BOOK_DRAFT_REVISION_CONFLICT', '制作任务已更新，请刷新后操作。')
    }
    const probed = await runtime.renderer.probeAudio(bytes)
    if (probed.duration < MIN_AUDIO_SECONDS || probed.duration > MAX_AUDIO_SECONDS) {
      throw new BookError('BOOK_AUDIO_DURATION', '音频时长应为 0.5 秒至 30 分钟。')
    }
    const now = new Date()
    const audio = await storeAudio(runtime, scope, {
      bookId,
      draftId: draft.id,
      bytes,
      fileName,
      contentType,
      duration: probed.duration,
      created: now.toISOString(),
    })
    const updated = applyAudioUpdate(draft, audio)
    const state = replaceDraftState(loaded.state, index, updated)
    const saved = await runtime.save(store, scope, loaded, state, now)
    runtime.audit(scope, 'book_studio_audio', bookId, {
      draftId,
      audioId: audio.id,
      revision: updated.revision,
      duration: audio.duration,
    })
    return runtime.respond(scope, saved)
  })
}

async function storeAudio(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  input: {
    bookId: string
    draftId: string
    bytes: Buffer
    fileName: string
    contentType: string
    duration: number
    created: string
  },
): Promise<StudioAudio> {
  const caller = runtime.callerOf(scope)
  const audioId = randomHexId()
  const version = await runtime.platform.upload(caller, {
    bytes: input.bytes,
    fileName: input.fileName,
    contentType: input.contentType,
    retentionClass: 'original',
  })
  await runtime.platform.acquireHold(
    caller,
    version.versionId,
    `book-audio:${input.bookId}:${input.draftId}:${audioId}`,
  )
  return buildStudioAudio({
    id: audioId,
    versionId: version.versionId,
    bytes: input.bytes,
    contentType: input.contentType,
    fileName: input.fileName,
    duration: input.duration,
    created: input.created,
  })
}
