import type { AccessResult } from './access-policy.js'
import type { BookStore } from './book-store.js'
import { BookError } from './books/errors.js'
import { parseStudioApproveBody, parseStudioEmptyBody } from './books/studio-policy.js'
import type { StudioCreationExport } from './books/creation-types.js'
import {
  buildScenes,
  PALETTES,
  randomHexId,
  STUDIO_FPS,
  STUDIO_HEIGHT,
  STUDIO_WIDTH,
  type StudioPalette,
  type StudioScene,
  type TimelineLike,
} from './books/studio.js'
import {
  buildExportEntry,
  exportBundle,
  exportNames,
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
import { casGet, casKeyOf, casPut } from './book-creation-cas.js'
import { cachedFilm, type CachedFilm } from './book-studio-film-cache.js'
import { bookTimelinePolicyFingerprint } from './book-studio-cache-policy.js'

function timelineLikeOf(value: unknown): TimelineLike | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const sentences = (value as { sentences?: unknown }).sentences
  return Array.isArray(sentences) ? (value as TimelineLike) : null
}

async function timelineFor(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  bookId: string,
  draftId: string,
  audio: ReturnType<typeof lockableAudio>,
): Promise<TimelineLike> {
  const capability = await runtime.platform.transcriptionCapability(runtime.callerOf(scope))
  const policyFingerprint = bookTimelinePolicyFingerprint({
    scope,
    bookId,
    draftId,
    audio,
    capability,
  })
  const key = casKeyOf('timeline:v2', [
    bookId,
    draftId,
    audio.versionId,
    audio.sha256,
    String(audio.byteSize),
    policyFingerprint,
  ])
  const cached = await casGet(key).catch(() => null)
  if (cached !== null) {
    try {
      const decoded = timelineLikeOf(JSON.parse(cached.toString('utf8')))
      if (decoded !== null) return decoded
    } catch {
      // 缓存损坏时回源转写。
    }
  }
  const timeline = await runtime.platform.transcribe(runtime.callerOf(scope), {
    versionId: audio.versionId,
    sha256: audio.sha256,
    byteSize: audio.byteSize,
    idempotencyKey: `book-speech-${bookId}-${draftId}-${randomHexId()}`,
  })
  await casPut(key, Buffer.from(JSON.stringify(timeline), 'utf8')).catch(() => false)
  return timeline
}

export async function lockCore(
  runtime: BookStudioRuntime,
  store: BookStore,
  scope: ServiceScope,
  loaded: LoadedStudio,
  draftId: string,
): Promise<LoadedStudio> {
  const index = runtime.draftIndex(loaded.state, draftId)
  const draft = loaded.state.drafts[index]!
  const audio = lockableAudio(draft)
  const timeline = await timelineFor(runtime, scope, loaded.detail.book.id, draft.id, audio)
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

export type LayoutsCoreInput = {
  draftId: string
  scenes?: readonly StudioScene[]
}

export async function layoutsCore(
  runtime: BookStudioRuntime,
  store: BookStore,
  scope: ServiceScope,
  loaded: LoadedStudio,
  input: LayoutsCoreInput,
): Promise<LoadedStudio> {
  const draftId = input.draftId
  const index = runtime.draftIndex(loaded.state, draftId)
  const draft = loaded.state.drafts[index]!
  const locked = currentLayoutLock(draft)
  let scenes: StudioScene[]
  if (input.scenes === undefined) {
    const built = buildScenes(locked, draft.pageRefs)
    if (!built.ok) throw new BookError(built.code, built.message)
    scenes = built.value
  } else {
    if (input.scenes.length === 0) {
      throw new BookError('BOOK_RENDER_FAILED', '延续分镜为空，无法生成排版。')
    }
    scenes = input.scenes.map((scene) => ({ ...scene, tokens: [...scene.tokens] }))
  }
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
    const saved = await layoutsCore(runtime, store, scope, loaded, { draftId })
    return runtime.respond(scope, saved)
  })
}

export async function approveCore(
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

type CreationFinalizeContext = {
  draft: LoadedStudio['state']['drafts'][number]
  palette: StudioPalette
  rendered: CachedFilm
  unique: number
  exportId: string
  now: Date
}

type CreationExportBuilder = (context: CreationFinalizeContext) => StudioCreationExport

export type FinalizeCoreInput = {
  draftId: string
  creation?: CreationExportBuilder
}

type FinalBundleInput = {
  runtime: BookStudioRuntime
  scope: ServiceScope
  draftId: string
  draft: LoadedStudio['state']['drafts'][number]
  bookId: string
}

async function prepareFinalBundle(input: FinalBundleInput) {
  const { approval, audio } = finalApprovalOf(input.draft)
  const unique = motionCheckOf(input.draft)
  const caller = input.runtime.callerOf(input.scope)
  const audioBytes = await verifiedSourceAudio(input.runtime.platform, caller, audio)
  const palette = PALETTES[approval.option]!
  const rendered = await cachedFilm({
    runtime: input.runtime,
    scope: input.scope,
    bookId: input.bookId,
    draft: input.draft,
    palette,
    audioBytes,
  })
  const { srtBytes, zipBytes } = exportBundle(input.draft, input.bookId, palette, audioBytes)
  const now = new Date()
  const exportId = `final-${randomHexId()}`
  const names = exportNames(input.draft)
  const versions = await uploadExportArtifacts(input.runtime.platform, caller, {
    bookId: input.bookId,
    draftId: input.draftId,
    exportId,
    names,
    rendered,
    srtBytes,
    zipBytes,
  })
  return { approval, audio, unique, palette, rendered, srtBytes, zipBytes, now, exportId, names, versions }
}

export async function finalizeCore(
  runtime: BookStudioRuntime,
  store: BookStore,
  scope: ServiceScope,
  loaded: LoadedStudio,
  input: FinalizeCoreInput,
): Promise<LoadedStudio> {
  const draftId = input.draftId
  const index = runtime.draftIndex(loaded.state, draftId)
  const draft = loaded.state.drafts[index]!
  const bundle = await prepareFinalBundle({
    runtime,
    scope,
    draftId,
    draft,
    bookId: loaded.detail.book.id,
  })
  const creation = input.creation?.({
    draft,
    palette: bundle.palette,
    rendered: bundle.rendered,
    unique: bundle.unique,
    exportId: bundle.exportId,
    now: bundle.now,
  })
  const entry = buildExportEntry({
    draft,
    palette: bundle.palette,
    audioVersionId: bundle.audio.versionId,
    rendered: bundle.rendered,
    unique: bundle.unique,
    srtBytes: bundle.srtBytes,
    zipBytes: bundle.zipBytes,
    exportId: bundle.exportId,
    names: bundle.names,
    versions: bundle.versions,
    now: bundle.now,
    ...(creation === undefined ? {} : { creation }),
  })
  const updated = { ...draft, stage: 'done' as const, exports: [...draft.exports, entry] }
  const state = replaceDraftState(loaded.state, index, updated)
  const saved = await runtime.save(store, scope, loaded, state, bundle.now)
  runtime.audit(scope, 'book_studio_final', loaded.detail.book.id, {
    draftId,
    exportId: bundle.exportId,
    revision: draft.revision,
    palette: bundle.approval.option,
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
    const saved = await finalizeCore(runtime, store, scope, loaded, { draftId })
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
    loaded = await layoutsCore(runtime, store, scope, loaded, { draftId })
    const index = runtime.draftIndex(loaded.state, draftId)
    loaded = await approveCore(runtime, store, scope, loaded, {
      draftId,
      revision: loaded.state.drafts[index]!.revision,
      option: 0,
    })
    loaded = await finalizeCore(runtime, store, scope, loaded, { draftId })
    runtime.audit(scope, 'book_studio_one_click', bookId, { draftId })
    return runtime.respond(scope, loaded)
  })
}
