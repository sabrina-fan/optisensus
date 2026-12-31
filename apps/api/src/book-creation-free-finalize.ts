import { commitCreation } from './book-creation-control.js'
import { recheckCreationSound } from './book-creation-foley.ts'
import { voiceSource } from './book-creation-voice.ts'
import type { FreeFilm } from './books/free-film.js'
import type { CreationRunRecord, FreeModelOutput, StudioCreationExport } from './books/creation-types.js'
import { PALETTES, randomHexId, type StudioDraft, type StudioScene } from './books/studio.js'
import type { FreeSandboxOutput } from './render/free-sandbox.js'
import { buildFreeExport, freeRunRenderOf, freeSceneOf } from './book-creation-free-export.js'
import { bookScopeOf } from './book-http-support.js'
import type { CreationContext } from './book-creation-planner.js'
import {
  buildExportEntry,
  exportBundle,
  exportNames,
  uploadExportArtifacts,
} from './book-studio-finalize-support.js'
import { replaceDraftState } from './book-studio-draft-rules.js'

export type ConfirmedCreation = {
  loaded: CreationContext['loaded']
  run: CreationRunRecord
}

function recordOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

export type FreeRenderContext = {
  ctx: CreationContext
  run: CreationRunRecord
  output: FreeModelOutput
  confirmation: Record<string, unknown>
  invocationId: string
  usage: Record<string, unknown> | null
  film?: FreeFilm
  brief: string
}

export type FreePrepared = {
  current: CreationContext['loaded']
  draft: StudioDraft
  locked: NonNullable<StudioDraft['locked']>
  audioBytes: Buffer
  index: number
}

type FreeUploadBundle = {
  exportId: string
  names: ReturnType<typeof exportNames>
  versions: Awaited<ReturnType<typeof uploadExportArtifacts>>
  srtBytes: Buffer
  zipBytes: Buffer
}

async function uploadFreeBundle(
  ctx: CreationContext,
  run: CreationRunRecord,
  baseDraft: StudioDraft,
  rendered: FreeSandboxOutput,
  audioBytes: Buffer,
): Promise<FreeUploadBundle> {
  const palette = PALETTES[0]!
  const { srtBytes, zipBytes } = exportBundle(baseDraft, ctx.bookId, palette, audioBytes)
  const exportId = `final-${randomHexId()}`
  const names = exportNames(baseDraft)
  const versions = await uploadExportArtifacts(ctx.runtime.platform, ctx.runtime.callerOf(ctx.scope), {
    bookId: ctx.bookId,
    draftId: run.draftId,
    exportId,
    names,
    rendered,
    srtBytes,
    zipBytes,
  })
  return { exportId, names, versions, srtBytes, zipBytes }
}

type FreeEntryInput = {
  input: FreeRenderContext
  prepared: FreePrepared
  rendered: FreeSandboxOutput
  baseDraft: StudioDraft
  scene: StudioScene
  upload: FreeUploadBundle
  now: Date
}

function freeExportEntryOf(args: FreeEntryInput): {
  entry: ReturnType<typeof buildExportEntry>
  creation: StudioCreationExport
} {
  const { input, prepared, rendered, baseDraft, scene, upload, now } = args
  const creation = buildFreeExport({
    run: input.run,
    draft: baseDraft,
    scene,
    output: input.output,
    rendered,
    confirmation: input.confirmation,
    invocationId: input.invocationId,
    usage: input.usage,
    brief: input.brief,
  })
  const entry = buildExportEntry({
    draft: baseDraft,
    palette: PALETTES[0]!,
    audioVersionId: prepared.draft.audio!.versionId,
    rendered: scene.creationSound
      ? { ...rendered, initialSound: voiceSource(prepared.draft.audio!) }
      : rendered,
    unique: new Set(baseDraft.scenes.map((s) => s.motion)).size,
    srtBytes: upload.srtBytes,
    zipBytes: upload.zipBytes,
    exportId: upload.exportId,
    names: upload.names,
    versions: upload.versions,
    now,
    creation,
  })
  return { entry, creation }
}

function freeBaseDraft(
  input: FreeRenderContext,
  prepared: FreePrepared,
  now: Date,
): { baseDraft: StudioDraft; scene: StudioScene } {
  const scenes = input.film?.map((shot) => shot.scene) ?? [
    freeSceneOf(prepared.draft, input.output, prepared.locked.frames),
  ]
  const scene = scenes[0]!
  const layoutVersion = `free-${input.run.id}`
  const baseDraft: StudioDraft = {
    ...prepared.draft,
    scenes,
    layoutVersion,
    layouts: [],
    approved: {
      option: 0,
      revision: prepared.draft.revision,
      layoutVersion,
      created: now.toISOString(),
    },
    stage: 'done',
  }
  return { baseDraft, scene }
}

export async function finalizeFreeRender(
  input: FreeRenderContext,
  prepared: FreePrepared,
  rendered: FreeSandboxOutput,
): Promise<ConfirmedCreation> {
  const { ctx, run } = input
  const now = new Date()
  const { baseDraft, scene } = freeBaseDraft(input, prepared, now)
  await recheckCreationSound(ctx, baseDraft)
  const upload = await uploadFreeBundle(ctx, run, baseDraft, rendered, prepared.audioBytes)
  const { entry, creation } = freeExportEntryOf({
    input,
    prepared,
    rendered,
    baseDraft,
    scene,
    upload,
    now,
  })
  const updatedDraft: StudioDraft = { ...baseDraft, exports: [...baseDraft.exports, entry] }
  const state = replaceDraftState(prepared.current.state, prepared.index, updatedDraft)
  commitCreation()
  const saved = await ctx.runtime.save(ctx.store, ctx.scope, prepared.current, state, now)
  const updatedRun = await ctx.store.updateRun(bookScopeOf(ctx.scope), ctx.bookId, run.id, run.version, {
    status: 'completed',
    draftExportId: upload.exportId,
    confirmation: input.confirmation,
    errorCode: null,
    render: freeRunRenderOf({
      exportId: upload.exportId,
      output: input.output,
      rendered,
      invocationId: input.invocationId,
      usage: input.usage,
      creation,
      model: run.model,
      billing: run.billing,
    }),
  })
  ctx.runtime.audit(ctx.scope, 'book_creation_free', ctx.bookId, {
    runId: run.id,
    exportId: upload.exportId,
    modelId: recordOf(run.model)?.modelId ?? null,
    invocationId: input.invocationId,
  })
  return { loaded: saved, run: updatedRun }
}

// 草稿与创作记录分两次写入。上次已保存草稿时，只补齐创作记录。
export async function recoverFreeExport(
  ctx: CreationContext,
  run: CreationRunRecord,
): Promise<ConfirmedCreation | null> {
  const draft = ctx.loaded.state.drafts.find((item) => item.id === run.draftId)
  const entry = draft?.exports.find(
    (item) => item.creation?.runId === run.id && item.creation.mode === 'free',
  )
  const creation = entry?.creation
  if (!entry || !creation?.free) return null
  const { confirmation: exportConfirmation, ...evidence } = creation.free
  const updated = await ctx.store.updateRun(bookScopeOf(ctx.scope), ctx.bookId, run.id, run.version, {
    status: 'completed',
    draftExportId: entry.id,
    errorCode: null,
    confirmation: recordOf(exportConfirmation) ?? run.confirmation,
    render: {
      ...evidence,
      stage: 'completed',
      exportId: entry.id,
      summary: creation.summary,
      rhythm: creation.rhythm,
    },
  })
  return { loaded: ctx.loaded, run: updated }
}
