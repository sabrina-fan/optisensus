import { randomUUID } from 'node:crypto'
import { referenceHolderId } from './asset-records.js'
import type { BatchEnrollView } from './books/creation-batch-types.js'
import type { StudioDraft, StudioExport } from './books/studio.js'
import { studioEditorSubtitles } from './book-creation-enroll-subtitles.js'
import { buildInitialSnapshot, revisionSummary } from './editor/timeline.js'
import type { BookHandoffMetadata, HandoffRecord, HandoffScope } from './editor-delivery/types.js'
import type { EditorAssetRef, EditorRevisionRecord, EditorScope, SubtitleInput } from './editor/types.js'
import type { BookStudioRuntime, ServiceScope } from './book-studio-runtime.js'

type EnrollInput = {
  runtime: BookStudioRuntime
  scope: ServiceScope
  book: BookHandoffMetadata
  draft: StudioDraft
  exported: StudioExport
}

type HandoffDraft = {
  handoff: HandoffRecord
  editorRecord: EditorRevisionRecord
  referenceId: string
}

function failedView(note: string): BatchEnrollView {
  return { status: 'failed', projectId: null, handoffId: null, note: note.slice(0, 300), reused: false }
}

function scopeOf(scope: ServiceScope): HandoffScope {
  return { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: 'cy' }
}

function artistSubtitles(draft: StudioDraft, exported: StudioExport): SubtitleInput[] {
  const locked = draft.locked
  if (locked === null) return []
  return studioEditorSubtitles({
    captions: locked.captions,
    sourceFps: locked.fps,
    targetFps: exported.fps,
    frameCount: exported.frames,
  })
}

type HandoffContext = EnrollInput & { source: EditorAssetRef }

type AssetStore = Awaited<ReturnType<BookStudioRuntime['database']['assetStore']>>
type DeliveryStore = Awaited<ReturnType<BookStudioRuntime['database']['deliveryStore']>>
type FilmVersion = Awaited<ReturnType<BookStudioRuntime['platform']['getVersion']>>

function targetScopeOf(scope: ServiceScope, targetProjectId: string): EditorScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'cy',
    projectId: targetProjectId,
  }
}

function editorRecordOf(input: {
  scope: ServiceScope
  targetProjectId: string
  snapshot: EditorRevisionRecord['snapshot']
  now: string
}): EditorRevisionRecord {
  const { scope, targetProjectId, snapshot, now } = input
  return {
    id: `edr_${randomUUID()}`,
    scope: targetScopeOf(scope, targetProjectId),
    revision: 0,
    snapshot,
    summary: revisionSummary(snapshot, {
      revision: 0,
      createdAt: now,
      createdByUserId: scope.userId,
    }),
    createdByUserId: scope.userId,
    createdAt: now,
  }
}

function bookTiming(draft: StudioDraft, exported: StudioExport) {
  // Follow mode can retain the previous film's rhythm. Only use the actual rendered draft.
  if (draft.revision !== exported.revision || !draft.scenes.length) return {}
  const ends = draft.scenes.map((scene) => scene.to)
  if (
    ends.at(-1) !== exported.frames ||
    !draft.scenes.every(
      (s, i) => Number.isSafeInteger(s.to) && s.from === (i === 0 ? 0 : ends[i - 1]) && s.to > s.from,
    )
  )
    throw new Error('图书分镜时间与成片不一致')
  return { bookShotEnds: ends }
}

function handoffRecordOf(input: {
  context: HandoffContext
  handoffId: string
  targetProjectId: string
  now: string
}): HandoffRecord {
  const { context, handoffId, targetProjectId, now } = input
  const { scope, book, draft, exported, source } = context
  return {
    id: handoffId,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'cy',
    sourceKind: 'book-draft',
    sourceId: exported.id,
    sourceVersion: exported.revision,
    sourceTitle: draft.title,
    sourceProjectId: `book-film:${book.bookId}`,
    sourceAsset: source,
    targetProjectId,
    targetProjectName: `${draft.title.slice(0, 197)} · 工程`.slice(0, 200),
    metadata: { module: 'book-draft', book: { ...book }, ...bookTiming(draft, exported) },
    createdByUserId: scope.userId,
    createdAt: now,
  }
}

function handoffDraftOf(input: HandoffContext): HandoffDraft {
  const { scope, draft, exported, source } = input
  const now = new Date().toISOString()
  const handoffId = `hof_${randomUUID()}`
  const targetProjectId = `prj_${randomUUID()}`
  const referenceId = `ref_${randomUUID()}`
  const snapshot = buildInitialSnapshot(
    {
      width: exported.width,
      height: exported.height,
      fps: exported.fps,
      frameCount: exported.frames,
      subtitles: artistSubtitles(draft, exported),
    },
    source,
  )
  return {
    handoff: handoffRecordOf({ context: input, handoffId, targetProjectId, now }),
    editorRecord: editorRecordOf({ scope, targetProjectId, snapshot, now }),
    referenceId,
  }
}

function reusedView(projectId: string, handoffId: string): BatchEnrollView {
  return {
    status: 'enrolled',
    projectId,
    handoffId,
    note: '已复用既有工程交接。',
    reused: true,
  }
}

function sourceKeyOf(exported: StudioExport) {
  return { sourceKind: 'book-draft' as const, sourceId: exported.id, sourceVersion: exported.revision }
}

export async function findCreationEnrollment(
  delivery: DeliveryStore,
  scope: ServiceScope,
  exported: StudioExport,
): Promise<BatchEnrollView | null> {
  const existing = await delivery.findHandoffBySource(scopeOf(scope), sourceKeyOf(exported))
  return existing === null ? null : reusedView(existing.targetProjectId, existing.id)
}

function versionMismatch(exported: StudioExport, version: FilmVersion): boolean {
  return version.status !== 'ready' || version.sha256 !== exported.sha256
}

async function registerSource(input: {
  assets: AssetStore
  scope: ServiceScope
  bookId: string
  draft: StudioDraft
  exported: StudioExport
  version: FilmVersion
}): Promise<{
  registered: Awaited<ReturnType<AssetStore['registerGeneratedArtifact']>>
  source: EditorAssetRef
}> {
  const { assets, scope, bookId, draft, exported, version } = input
  const registered = await assets.registerGeneratedArtifact({
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    projectId: `book-film:${bookId}`,
    assetId: `ast_${randomUUID()}`,
    linkId: `alv_${randomUUID()}`,
    assetName: `${draft.title} · 成片`,
    category: 'video',
    purpose: 'output',
    platformVersionId: exported.filmVersionId,
    digest: exported.sha256,
    byteSize: version.byteSize,
    mediaType: version.contentType,
    fileName: exported.file,
  })
  const source: EditorAssetRef = {
    assetId: registered.asset.id,
    versionId: registered.link.platformVersionId,
    name: registered.asset.name,
    kind: 'video',
    contentType: registered.link.contentType,
    fileName: registered.link.fileName,
    sha256: registered.link.sha256,
    byteSize: registered.link.byteSize,
  }
  return { registered, source }
}

async function linkTarget(input: {
  assets: AssetStore
  delivery: DeliveryStore
  scope: ServiceScope
  handoffScope: HandoffScope
  records: HandoffDraft
  registered: Awaited<ReturnType<AssetStore['registerGeneratedArtifact']>>
  source: EditorAssetRef
  holderId: string
}): Promise<boolean> {
  const { assets, delivery, scope, handoffScope, records, registered, source, holderId } = input
  try {
    await assets.createReference({
      id: records.referenceId,
      assetId: source.assetId,
      versionLinkId: registered.link.id,
      platformVersionId: source.versionId,
      projectId: records.handoff.targetProjectId,
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      holderId,
      state: 'active',
    })
    return true
  } catch {
    await delivery
      .deleteHandoffTarget(handoffScope, records.handoff.id, records.handoff.targetProjectId)
      .catch(() => undefined)
    return false
  }
}

export async function enrollCreationExport(input: EnrollInput): Promise<BatchEnrollView> {
  const { runtime, scope, book, draft, exported } = input
  let releaseHold: (() => Promise<void>) | null = null
  try {
    const delivery = await runtime.database.deliveryStore()
    const existing = await findCreationEnrollment(delivery, scope, exported)
    if (existing !== null) return existing
    const assets = await runtime.database.assetStore()
    const handoffScope = scopeOf(scope)
    const caller = runtime.callerOf(scope)
    const version = await runtime.platform.getVersion(caller, exported.filmVersionId)
    if (versionMismatch(exported, version)) return failedView('成片版本校验失败，未入工程。')
    const { registered, source } = await registerSource({
      assets,
      scope,
      bookId: book.bookId,
      draft,
      exported,
      version,
    })
    const records = handoffDraftOf({ runtime, scope, book, draft, exported, source })
    const holderId = referenceHolderId(records.referenceId)
    await runtime.platform.acquireHold(caller, source.versionId, holderId)
    releaseHold = () => runtime.platform.releaseHold(caller, source.versionId, holderId)
    const created = await delivery.createHandoffWithProject({
      handoff: records.handoff,
      editorRecord: records.editorRecord,
    })
    if (created.kind === 'reused') {
      await releaseHold().catch(() => undefined)
      return reusedView(created.handoff.targetProjectId, created.handoff.id)
    }
    const linked = await linkTarget({
      assets,
      delivery,
      scope,
      handoffScope,
      records,
      registered,
      source,
      holderId,
    })
    if (!linked) {
      await releaseHold().catch(() => undefined)
      releaseHold = null
      return failedView('工程素材引用创建失败，未入工程。')
    }
    return {
      status: 'enrolled',
      projectId: records.handoff.targetProjectId,
      handoffId: records.handoff.id,
      note: '已自动入工程。',
      reused: false,
    }
  } catch (error) {
    if (releaseHold !== null) await releaseHold().catch(() => undefined)
    const message = error instanceof Error ? error.message : '自动入工程失败'
    return failedView(message)
  }
}
