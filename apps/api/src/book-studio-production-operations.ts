import { withActiveCreation } from './book-creation-stop.js'
import { commitCreation } from './book-creation-control.js'
import { studioFootage } from './book-creation-footage.js'
import { cueUsage } from './books/creation-cues.js'
import { planBookCues, verifyBookCues } from './book-studio-cues.js'
import { studioPages } from './book-studio-pages.js'
import { verifyBookReferences } from './book-studio-reference-access.js'
import { visualLayout } from './book-studio-reference-layout.js'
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
import { timelineFor } from './book-studio-voice.js'
import { cachedFilm, type CachedFilm } from './book-studio-film-cache.js'
import type { BookTranscriptionMode } from './book-transcription-policy.js'

type LockCoreInput = {
  runtime: BookStudioRuntime
  store: BookStore
  scope: ServiceScope
  loaded: LoadedStudio
  draftId: string
  mode: BookTranscriptionMode
}

export async function lockCore({
  runtime,
  store,
  scope,
  loaded,
  draftId,
  mode,
}: LockCoreInput): Promise<LoadedStudio> {
  const index = runtime.draftIndex(loaded.state, draftId)
  const draft = loaded.state.drafts[index]!
  const audio = lockableAudio(draft)
  const timeline = await timelineFor({ runtime, store, scope, loaded, draft, audio, mode })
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
    const saved = await lockCore({ runtime, store, scope, loaded, draftId, mode: 'guided' })
    return runtime.respond(scope, saved)
  })
}

export type LayoutsCoreInput = {
  draftId: string
  scenes?: readonly StudioScene[]
}

function pageStamp(pages: { digest: string } | undefined) {
  return pages?.digest.slice(0, 32) ?? ''
}

async function layoutPlan(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  loaded: LoadedStudio,
  input: LayoutsCoreInput,
  draft: LoadedStudio['state']['drafts'][number],
) {
  const locked = currentLayoutLock(draft)
  const planned = layoutScenes(input, locked, draft)
  const { design, loaded: base } = await visualLayout(runtime, scope, loaded, draft, planned)
  const scenes = input.scenes ? await planBookCues(runtime, scope, planned, locked.audioHash) : planned
  return { scenes, design, loaded: base, locked }
}

export async function layoutsCore(
  runtime: BookStudioRuntime,
  store: BookStore,
  scope: ServiceScope,
  loaded: LoadedStudio,
  input: LayoutsCoreInput,
): Promise<LoadedStudio> {
  const { draftId } = input
  const index = runtime.draftIndex(loaded.state, draftId)
  const draft = loaded.state.drafts[index]!
  const { scenes, design, loaded: base, locked } = await layoutPlan(runtime, scope, loaded, input, draft)
  const nodes = design?.referenceAnalysis ? [0, 1, 2].map((i) => scenes[Math.min(i, scenes.length - 1)]!) : []
  const previewFrame = layoutPreviewFrame(scenes)
  const pages = await studioPages(runtime.bookAssets, scope, base.detail, draft, scenes)
  const footage = await studioFootage({ runtime, scope, bookId: loaded.detail.book.id }, scenes, true)
  const previews = await runtime.renderer.renderLayoutPreviews({
    footage,
    title: draft.title,
    ...(pages ? { pages } : {}),
    scenes,
    captions: locked.captions,
    frames: locked.frames,
    fps: STUDIO_FPS,
    width: STUDIO_WIDTH,
    height: STUDIO_HEIGHT,
    ...(design
      ? { colors: design.palette, previewFrames: nodes.map((scene) => layoutPreviewFrame([scene])) }
      : {}),
    previewFrame,
  })
  // 随机部分区分重复排版，摘要绑定实际使用的源版本、封面和镜头页。
  const layoutVersion = randomHexId() + pageStamp(pages)
  const bookId = loaded.detail.book.id
  const layouts = await uploadLayoutPreviews(runtime.platform, runtime.callerOf(scope), {
    bookId,
    draft,
    previews,
    layoutVersion,
    nodes,
    ...(design ? { colors: design.palette } : {}),
    frame: previewFrame,
  })
  const now = new Date()
  const updated = layoutUpdatedDraft(
    {
      ...base.state.drafts[index]!,
      referenceAnalysis: design?.referenceAnalysis ?? null,
      styleAnalysis: design?.styleAnalysis ?? null,
    },
    { scenes, layouts, layoutVersion },
  )
  const state = replaceDraftState(base.state, index, updated)
  const saved = await runtime.save(store, scope, base, state, now)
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
  await verifyBookReferences(runtime, scope, draft)
  await verifyBookCues(runtime, scope, draft.scenes)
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

export type FinalizeCoreInput = {
  draftId: string
  commitFootage?: () => Promise<void>
  creation?: (context: CreationFinalizeContext) => StudioCreationExport
}

type FinalBundleInput = {
  detail: LoadedStudio['detail']
  runtime: BookStudioRuntime
  scope: ServiceScope
  draftId: string
  draft: LoadedStudio['state']['drafts'][number]
  bookId: string
}

async function prepareFinalBundle(input: FinalBundleInput) {
  const { approval, audio } = finalApprovalOf(input.draft)
  await verifyBookReferences(input.runtime, input.scope, input.draft)
  await verifyBookCues(input.runtime, input.scope, input.draft.scenes)
  const unique = motionCheckOf(input.draft)
  const caller = input.runtime.callerOf(input.scope)
  const audioBytes = await verifiedSourceAudio(input.runtime.platform, caller, audio)
  const palette = { ...PALETTES[approval.option]!, ...input.draft.layouts[approval.option]!.palette }
  const pages = await studioPages(
    input.runtime.bookAssets,
    input.scope,
    input.detail,
    input.draft,
    input.draft.scenes,
  )
  if (approval.layoutVersion.slice(16) !== pageStamp(pages)) {
    throw new BookError('BOOK_LAYOUT_STALE', '书页已变化，请重新生成并确认排版。')
  }
  const rendered = await cachedFilm({
    ...(pages ? { pages } : {}),
    runtime: input.runtime,
    scope: input.scope,
    bookId: input.bookId,
    draft: input.draft,
    palette,
    audioBytes,
  })
  const { srtBytes, zipBytes } = exportBundle(input.draft, input.bookId, palette, audioBytes, pages?.slots)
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
  const { draftId } = input
  const index = runtime.draftIndex(loaded.state, draftId)
  const draft = loaded.state.drafts[index]!
  const bundle = await prepareFinalBundle({
    detail: loaded.detail,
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
    ...(creation === undefined ? {} : { creation: { ...creation, ...cueUsage(draft.scenes) } }),
  })
  const updated = { ...draft, stage: 'done' as const, exports: [...draft.exports, entry] }
  const state = replaceDraftState(loaded.state, index, updated)
  await studioFootage({ runtime, scope, bookId: loaded.detail.book.id }, draft.scenes)
  commitCreation()
  await input.commitFootage?.()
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
    return withActiveCreation(
      { runtime, scope, bookId },
      draftId,
      `bcr_${randomHexId()}`,
      async (runtime) => {
        let loaded = await runtime.loaded(store, scope, bookId)
        loaded = await lockCore({ runtime, store, scope, loaded, draftId, mode: 'auto' })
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
      },
    )
  })
}
function layoutScenes(
  input: LayoutsCoreInput,
  locked: ReturnType<typeof currentLayoutLock>,
  draft: LoadedStudio['state']['drafts'][number],
) {
  if (input.scenes) {
    if (!input.scenes.length) throw new BookError('BOOK_RENDER_FAILED', '延续分镜为空，无法生成排版。')
    return input.scenes.map((scene) => ({ ...scene, tokens: [...scene.tokens] }))
  }
  const built = buildScenes(locked, draft.pageRefs)
  if (!built.ok) throw new BookError(built.code, built.message)
  return built.value
}
