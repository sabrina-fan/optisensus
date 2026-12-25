import type { AccessResult } from './access-policy.js'
import type { BookStore } from './book-store.js'
import { BookError } from './books/errors.js'
import { parseStudioApproveBody, parseStudioEmptyBody } from './books/studio-policy.js'
import {
  buildScenes,
  PALETTES,
  randomHexId,
  STUDIO_FPS,
  STUDIO_HEIGHT,
  STUDIO_WIDTH,
} from './books/studio.js'
import {
  buildExportEntry,
  exportBundle,
  exportNames,
  filmRenderRequest,
  uploadExportArtifacts,
  verifiedSourceAudio,
} from './book-studio-finalize-support.js'
import { layoutPreviewFrame, layoutUpdatedDraft, uploadLayoutPreviews } from './book-studio-layout-support.js'
import type { BookStudioRoute, BookStudioRuntime, LoadedStudio, ServiceScope } from './book-studio-runtime.js'
import {
  approvalOptionOf,
  assertApprovableDraft,
  buildApprovedDraft,
  buildLockedDraft,
  currentLayoutLock,
  finalApprovalOf,
  lockableAudio,
  motionCheckOf,
} from './book-studio-transition-rules.js'
import { replaceDraftState } from './book-studio-draft-rules.js'

async function lockCore(
  runtime: BookStudioRuntime,
  store: BookStore,
  scope: ServiceScope,
  loaded: LoadedStudio,
  draftId: string,
): Promise<LoadedStudio> {
  const index = runtime.draftIndex(loaded.state, draftId)
  const draft = loaded.state.drafts[index]!
  const audio = lockableAudio(draft)
  const timeline = await runtime.platform.transcribe(runtime.callerOf(scope), {
    versionId: audio.versionId,
    sha256: audio.sha256,
    byteSize: audio.byteSize,
    idempotencyKey: `book-speech-${loaded.detail.book.id}-${draft.id}-${randomHexId()}`,
  })
  const now = new Date()
  const updated = buildLockedDraft(draft, audio, timeline, now)
  const state = replaceDraftState(loaded.state, index, updated)
  const saved = await runtime.save(store, scope, loaded, state, now)
  runtime.audit(scope, 'book_studio_lock', loaded.detail.book.id, {
    draftId,
    frames: updated.locked!.frames,
    match: updated.locked!.match,
  })
  return saved
}

export async function lockDraftOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  draftId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_lock', true, async (scope) => {
    runtime.requireBookId(bookId)
    runtime.input(parseStudioEmptyBody(body))
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const saved = await lockCore(runtime, store, scope, loaded, draftId)
    return runtime.respond(scope, saved)
  })
}

async function layoutsCore(
  runtime: BookStudioRuntime,
  store: BookStore,
  scope: ServiceScope,
  loaded: LoadedStudio,
  draftId: string,
): Promise<LoadedStudio> {
  const index = runtime.draftIndex(loaded.state, draftId)
  const draft = loaded.state.drafts[index]!
  const locked = currentLayoutLock(draft)
  const built = buildScenes(locked, draft.pageRefs)
  if (!built.ok) throw new BookError(built.code, built.message)
  const scenes = built.value
  const previewFrame = layoutPreviewFrame(scenes)
  const previews = await runtime.renderer.renderLayoutPreviews({
    scenes,
    captions: locked.captions,
    frames: locked.frames,
    fps: STUDIO_FPS,
    width: STUDIO_WIDTH,
    height: STUDIO_HEIGHT,
    previewFrame,
  })
  const layoutVersion = randomHexId()
  const bookId = loaded.detail.book.id
  const layouts = await uploadLayoutPreviews(runtime.platform, runtime.callerOf(scope), {
    bookId,
    draft,
    previews,
    layoutVersion,
    frame: previewFrame,
  })
  const now = new Date()
  const updated = layoutUpdatedDraft(draft, { scenes, layouts, layoutVersion })
  const state = replaceDraftState(loaded.state, index, updated)
  const saved = await runtime.save(store, scope, loaded, state, now)
  runtime.audit(scope, 'book_studio_layouts', bookId, {
    draftId,
    layoutVersion,
    scenes: scenes.length,
  })
  return saved
}

export async function generateLayoutsOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  draftId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_layouts', true, async (scope) => {
    runtime.requireBookId(bookId)
    runtime.input(parseStudioEmptyBody(body))
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const saved = await layoutsCore(runtime, store, scope, loaded, draftId)
    return runtime.respond(scope, saved)
  })
}

async function approveCore(
  runtime: BookStudioRuntime,
  store: BookStore,
  scope: ServiceScope,
  loaded: LoadedStudio,
  input: { draftId: string; revision: number; option: unknown },
): Promise<LoadedStudio> {
  const index = runtime.draftIndex(loaded.state, input.draftId)
  const draft = loaded.state.drafts[index]!
  assertApprovableDraft(draft, input.revision)
  const option = approvalOptionOf(draft, input.option)
  const now = new Date()
  const updated = buildApprovedDraft(draft, option, now)
  const state = replaceDraftState(loaded.state, index, updated)
  const saved = await runtime.save(store, scope, loaded, state, now)
  runtime.audit(scope, 'book_studio_approve', loaded.detail.book.id, {
    draftId: input.draftId,
    revision: draft.revision,
    option,
  })
  return saved
}

export async function approveDraftOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  draftId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_approve', true, async (scope) => {
    runtime.requireBookId(bookId)
    const parsed = runtime.input(parseStudioApproveBody(body))
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const saved = await approveCore(runtime, store, scope, loaded, {
      draftId,
      revision: parsed.revision,
      option: parsed.option,
    })
    return runtime.respond(scope, saved)
  })
}

async function finalizeCore(
  runtime: BookStudioRuntime,
  store: BookStore,
  scope: ServiceScope,
  loaded: LoadedStudio,
  draftId: string,
): Promise<LoadedStudio> {
  const index = runtime.draftIndex(loaded.state, draftId)
  const draft = loaded.state.drafts[index]!
  const { approval, audio } = finalApprovalOf(draft)
  const unique = motionCheckOf(draft)
  const caller = runtime.callerOf(scope)
  const audioBytes = await verifiedSourceAudio(runtime.platform, caller, audio)
  const palette = PALETTES[approval.option]!
  const rendered = await runtime.renderer.renderFilm(filmRenderRequest(draft, palette, audioBytes))
  const { srtBytes, zipBytes } = exportBundle(draft, loaded.detail.book.id, palette, audioBytes)
  const now = new Date()
  const exportId = `final-${randomHexId()}`
  const names = exportNames(draft)
  const versions = await uploadExportArtifacts(runtime.platform, caller, {
    bookId: loaded.detail.book.id,
    draftId,
    exportId,
    names,
    rendered,
    srtBytes,
    zipBytes,
  })
  const entry = buildExportEntry({
    draft,
    palette,
    audioVersionId: audio.versionId,
    rendered,
    unique,
    srtBytes,
    zipBytes,
    exportId,
    names,
    versions,
    now,
  })
  const updated = { ...draft, stage: 'done' as const, exports: [...draft.exports, entry] }
  const state = replaceDraftState(loaded.state, index, updated)
  const saved = await runtime.save(store, scope, loaded, state, now)
  runtime.audit(scope, 'book_studio_final', loaded.detail.book.id, {
    draftId,
    exportId,
    revision: draft.revision,
    palette: approval.option,
  })
  return saved
}

export async function finalizeDraftOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  draftId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_final', true, async (scope) => {
    runtime.requireBookId(bookId)
    runtime.input(parseStudioEmptyBody(body))
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    const saved = await finalizeCore(runtime, store, scope, loaded, draftId)
    return runtime.respond(scope, saved)
  })
}

export async function oneClickDraftOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  draftId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_one_click', true, async (scope) => {
    runtime.requireBookId(bookId)
    runtime.input(parseStudioEmptyBody(body))
    const store = await runtime.database.store()
    let loaded = await runtime.loaded(store, scope, bookId)
    loaded = await lockCore(runtime, store, scope, loaded, draftId)
    loaded = await layoutsCore(runtime, store, scope, loaded, draftId)
    const index = runtime.draftIndex(loaded.state, draftId)
    loaded = await approveCore(runtime, store, scope, loaded, {
      draftId,
      revision: loaded.state.drafts[index]!.revision,
      option: 0,
    })
    loaded = await finalizeCore(runtime, store, scope, loaded, draftId)
    runtime.audit(scope, 'book_studio_one_click', bookId, { draftId })
    return runtime.respond(scope, loaded)
  })
}
