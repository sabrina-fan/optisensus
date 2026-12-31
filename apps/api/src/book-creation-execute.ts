import { withActiveCreation } from './book-creation-stop.js'
import { endCreationError, checkCreation } from './book-creation-control.js'
import { preparedFootage, reserveFootage } from './book-creation-footage.js'
import { freezeCreationSound } from './book-creation-foley.ts'
import { sha256Hex } from './book-http-support.js'
import { bookScopeOf } from './book-http-support.js'
import type { CreationContext } from './book-creation-planner.js'
import { planForRequest } from './book-creation-planner.js'
import { planRecordOf } from './book-creation-support.js'
import { BookError } from './books/errors.js'
import { remapFollowScenes, rhythmFromScenes } from './books/creation-follow.js'
import type {
  CreationPlan,
  CreationRequest,
  CreationRunRecord,
  StudioCreationExport,
} from './books/creation-types.js'
import { buildScenes, randomHexId, STUDIO_HEIGHT, STUDIO_WIDTH } from './books/studio.js'
import type { StudioDraft, StudioScene } from './books/studio.js'
import { approveCore, finalizeCore, layoutsCore, lockCore } from './book-studio-production-operations.js'

export type ExecutedCreation = {
  loaded: CreationContext['loaded']
  run: CreationRunRecord
}

type RenderedLike = {
  bytes: Buffer
  duration: number
  frames: number
  width: number
  height: number
  fps: number
}

function buildCreationExport(input: {
  runId: string
  plan: CreationPlan
  request: CreationRequest
  draft: StudioDraft
  rendered: RenderedLike
}): StudioCreationExport {
  const locked = input.draft.locked!
  const plan = input.plan
  const rhythm =
    plan.mode === 'follow' && plan.source !== undefined
      ? plan.source.rhythm.map((cut) => ({ ...cut }))
      : rhythmFromScenes(input.draft.scenes, locked.frames, locked.fps)
  return {
    runId: input.runId,
    mode: plan.mode,
    styleId: plan.styleId,
    styleName: plan.styleName,
    layout: plan.layout,
    layoutName: plan.layoutName,
    reason: plan.reason,
    seed: plan.seed,
    ...(plan.brief === undefined ? {} : { brief: plan.brief }),
    batchId: input.request.batchId ?? null,
    batchIndex: input.request.batchIndex ?? null,
    rhythm,
    summary: {
      title: input.draft.title,
      styleId: plan.styleId,
      styleName: plan.styleName,
      layout: plan.layout,
      layoutName: plan.layoutName,
      scenes: input.draft.scenes.length,
      frames: locked.frames,
      duration: input.rendered.duration,
      fps: locked.fps,
      sha256: sha256Hex(input.rendered.bytes),
    },
    ...(plan.mode === 'follow' && plan.source !== undefined ? { source: plan.source } : {}),
  }
}

function failedRenderEvidence(stage: string, error: unknown): Record<string, unknown> {
  const code = error instanceof BookError ? error.code : 'BOOK_CREATION_RENDER_FAILED'
  const message = error instanceof Error ? error.message : '创作执行失败'
  return { stage, errorCode: code, errorMessage: message.slice(0, 300) }
}

async function recordFailure(
  ctx: CreationContext,
  input: {
    runId: string
    draftId: string
    kind: 'single' | 'batch'
    plan: CreationPlan
    request: CreationRequest
    stage: string
    error: unknown
  },
): Promise<void> {
  try {
    await ctx.store.createRun(bookScopeOf(ctx.scope), {
      id: input.runId,
      bookId: ctx.bookId,
      workspaceId: ctx.scope.workspaceId,
      ownerNamespace: ctx.scope.ownerNamespace,
      workbench: 'cy',
      draftId: input.draftId,
      kind: input.kind,
      mode: input.plan.mode,
      status: 'failed',
      batchId: input.request.batchId ?? null,
      batchIndex: input.request.batchIndex ?? null,
      request: { ...input.request.original },
      plan: planRecordOf(input.plan),
      model: null,
      billing: null,
      confirmation: null,
      render: failedRenderEvidence(input.stage, input.error),
      styleId: input.plan.styleId,
      layoutOption: input.plan.layout,
      sourceExportId: input.plan.source?.exportId ?? null,
      draftExportId: null,
      errorCode: input.error instanceof BookError ? input.error.code : 'BOOK_CREATION_RENDER_FAILED',
      createdByUserId: ctx.scope.userId,
    })
  } catch {
    // 失败记录仅用于审计，不覆盖原始错误。
  }
}

type ProductionInput = {
  draftId: string
  kind: 'single' | 'batch'
  plan: CreationPlan
  request: CreationRequest
  runId: string
}

type ProductionProgress = { stage: string }

function creationScenes(lockedDraft: StudioDraft, input: ProductionInput) {
  if (!lockedDraft.locked) throw new BookError('BOOK_CREATION_SOURCE_UNAVAILABLE', '无法绑定当前配音。')
  let scenes: StudioScene[]
  if (input.plan.mode === 'follow' && input.plan.source !== undefined) {
    scenes = remapFollowScenes(input.plan.source, lockedDraft.locked, lockedDraft.pageRefs)
  } else {
    const result = buildScenes(lockedDraft.locked, lockedDraft.pageRefs)
    if (!result.ok) throw new BookError(result.code, result.message)
    scenes = result.value
  }
  return scenes
}

async function produceCreation(
  ctx: CreationContext,
  input: ProductionInput,
  progress: ProductionProgress,
): Promise<{ loaded: CreationContext['loaded']; exportId: string }> {
  const prepared = await preparedFootage(ctx, input)
  progress.stage = 'lock'
  let current = await lockCore({ ...ctx, draftId: input.draftId, mode: 'auto' })
  const index = ctx.runtime.draftIndex(current.state, input.draftId)
  const lockedDraft = current.state.drafts[index]!
  const scenes = creationScenes(lockedDraft, input)
  checkCreation()
  const reservation = await reserveFootage(ctx, lockedDraft, input.plan, scenes, prepared)
  try {
    progress.stage = 'layouts'
    current = await layoutsCore(ctx.runtime, ctx.store, ctx.scope, current, {
      draftId: input.draftId,
      // 预览、成片和缓存摘要共同使用同一组分镜。
      scenes: await freezeCreationSound(
        ctx,
        lockedDraft,
        scenes.map((scene) => ({
          ...scene,
          creationLayout: input.plan.layoutName,
          creationStyle: input.plan.styleId,
        })),
        input.request.original,
      ),
    })
    progress.stage = 'approve'
    const layoutDraft = current.state.drafts[index]!
    current = await approveCore(ctx.runtime, ctx.store, ctx.scope, current, {
      draftId: input.draftId,
      revision: layoutDraft.revision,
      option: input.plan.layout,
    })
    progress.stage = 'finalize'
    let exportId = ''
    current = await finalizeCore(ctx.runtime, ctx.store, ctx.scope, current, {
      draftId: input.draftId,
      ...(reservation ? { commitFootage: () => reservation.commit() } : {}),
      creation: (final) => {
        exportId = final.exportId
        return buildCreationExport({
          runId: input.runId,
          plan: input.plan,
          request: input.request,
          draft: final.draft,
          rendered: final.rendered,
        })
      },
    })
    return { loaded: current, exportId }
  } catch (error) {
    await reservation?.cancel().catch(() => undefined)
    throw error
  }
}

async function runProduction(
  ctx: CreationContext,
  input: ProductionInput,
): Promise<{ loaded: CreationContext['loaded']; exportId: string }> {
  const progress: ProductionProgress = { stage: 'lock' }
  try {
    return await produceCreation(ctx, input, progress)
  } catch (caught) {
    const error = endCreationError(caught)
    await recordFailure(ctx, {
      runId: input.runId,
      draftId: input.draftId,
      kind: input.kind,
      plan: input.plan,
      request: input.request,
      stage: progress.stage,
      error,
    })
    throw error
  }
}

type CompletedRunInput = {
  ctx: CreationContext
  runId: string
  draftId: string
  kind: 'single' | 'batch'
  plan: CreationPlan
  request: CreationRequest
  executed: { loaded: CreationContext['loaded']; exportId: string }
}

function creationExportOf(
  input: CompletedRunInput,
  finalDraft: StudioDraft,
): {
  exported: StudioDraft['exports'][number]
  creation: StudioCreationExport
} {
  const exported = finalDraft.exports.find((entry) => entry.id === input.executed.exportId)
  if (exported === undefined || exported.creation === undefined) {
    throw new BookError('BOOK_CREATION_RENDER_FAILED', '创作记录未关联到成片导出。')
  }
  return { exported, creation: exported.creation }
}

function footageUsage(scenes: StudioScene[]) {
  if (!scenes[0]?.footageProjectId) return {}
  return { footage: scenes.flatMap((s) => (s.footage ? [{ ...s.footage, from: s.from, to: s.to }] : [])) }
}

async function createCompletedRun(
  input: CompletedRunInput,
  finalDraft: StudioDraft,
): Promise<CreationRunRecord> {
  const { ctx, runId, draftId, kind, plan, request, executed } = input
  const { exported, creation } = creationExportOf(input, finalDraft)
  const locked = finalDraft.locked!
  const run = await ctx.store.createRun(bookScopeOf(ctx.scope), {
    id: runId,
    bookId: ctx.bookId,
    workspaceId: ctx.scope.workspaceId,
    ownerNamespace: ctx.scope.ownerNamespace,
    workbench: 'cy',
    draftId,
    kind,
    mode: plan.mode,
    status: 'completed',
    batchId: request.batchId ?? null,
    batchIndex: request.batchIndex ?? null,
    request: { ...request.original },
    plan: planRecordOf(plan),
    model: null,
    billing: null,
    confirmation: null,
    render: {
      stage: 'completed',
      ...footageUsage(finalDraft.scenes),
      exportId: executed.exportId,
      styleId: plan.styleId,
      layout: plan.layout,
      rhythm: creation.rhythm,
      summary: creation.summary,
      sha256: exported.sha256,
      frames: locked.frames,
      fps: locked.fps,
      duration: exported.duration,
      width: STUDIO_WIDTH,
      height: STUDIO_HEIGHT,
      palette: plan.layout,
    },
    styleId: plan.styleId,
    layoutOption: plan.layout,
    sourceExportId: plan.source?.exportId ?? null,
    draftExportId: executed.exportId,
    errorCode: null,
    createdByUserId: ctx.scope.userId,
  })
  ctx.runtime.audit(ctx.scope, 'book_creation_execute', ctx.bookId, {
    runId,
    mode: plan.mode,
    styleId: plan.styleId,
    layout: plan.layout,
    exportId: executed.exportId,
    batchId: request.batchId ?? null,
    sources: exported.source,
  })
  return run
}

export async function executeNonFreeCreation(
  ctx: CreationContext,
  draftId: string,
  request: CreationRequest,
  kind: 'single' | 'batch',
  options: { plan?: CreationPlan; runId?: string } = {},
): Promise<ExecutedCreation> {
  const planned =
    options.plan === undefined
      ? await planForRequest(ctx, draftId, request)
      : {
          plan: options.plan,
          draftId: ctx.loaded.state.drafts[ctx.runtime.draftIndex(ctx.loaded.state, draftId)]!.id,
        }
  const runId = options.runId ?? `bcr_${randomHexId()}`
  const executed = await withActiveCreation(ctx, planned.draftId, runId, (runtime) =>
    runProduction(
      { ...ctx, runtime },
      {
        draftId: planned.draftId,
        kind,
        plan: planned.plan,
        request,
        runId,
      },
    ),
  )
  const index = ctx.runtime.draftIndex(executed.loaded.state, planned.draftId)
  const finalDraft = executed.loaded.state.drafts[index]!
  const run = await createCompletedRun(
    {
      ctx,
      runId,
      draftId: planned.draftId,
      kind,
      plan: planned.plan,
      request,
      executed,
    },
    finalDraft,
  )
  return { loaded: executed.loaded, run }
}
