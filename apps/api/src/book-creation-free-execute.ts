import { commitCreation, checkCreation } from './book-creation-control.js'
import { freeFilmSound } from './book-creation-free-sound.ts'
import { withFreeClaim, FreeClaimLost } from './book-creation-free-claim.js'
import { FreeInvocationPending } from './book-studio-gateway-text.js'
import { renderBookPages } from './book-studio-pages.js'
import { planFreeFilm, type FreeFilm } from './books/free-film.js'
import { createHash } from 'node:crypto'
import type { ModelInvocationInput } from './mp-005-contract.js'
import { pageSequence, type FreeReservation } from './books/creation-free-reservation.js'
import { correctedFreeInput, freeTextInput } from './books/creation-free-prompt.js'
import type { FreeBillingView } from './book-creation-billing.service.js'
import type { CreationConfirmBody } from './books/creation-api.js'
import { BookError } from './books/errors.js'
import { parseFreeModelOutput } from './books/creation-free.js'
import type { CreationRunRecord, FreeModelOutput } from './books/creation-types.js'
import { STUDIO_HEIGHT, STUDIO_WIDTH } from './books/studio.js'
import { bookGatewayContext, bookScopeOf } from './book-http-support.js'
import type { FreeSandboxOutput } from './render/free-sandbox.js'
import { freeAstOf } from './book-creation-free-export.js'
import {
  finalizeFreeRender,
  recoverFreeExport,
  type ConfirmedCreation,
  type FreePrepared,
  type FreeRenderContext,
} from './book-creation-free-finalize.js'
import type { CreationContext } from './book-creation-planner.js'
import { freeModelSnapshot } from './book-creation-support.js'
import { verifiedSourceAudio } from './book-studio-finalize-support.js'
import { autoTimelineFor } from './book-studio-voice.js'
import { lockableAudio, buildLockedDraft } from './book-studio-transition-rules.js'

function recordOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function confirmationInvalid(message = '自由创作确认已失效，请重新确认模型与计费条件。'): BookError {
  return new BookError('BOOK_CREATION_CONFIRMATION_INVALID', message)
}

function assertConfirmMatches(run: CreationRunRecord, body: CreationConfirmBody): void {
  const stored = recordOf(run.confirmation)
  if (stored === null || stored.id !== body.confirmationId || stored.digest !== body.billingDigest) {
    throw confirmationInvalid()
  }
}

async function recordFreeFailure(
  ctx: CreationContext,
  run: CreationRunRecord,
  stage: string,
  error: unknown,
  extra: Record<string, unknown> = {},
): Promise<never> {
  if (error instanceof FreeClaimLost) throw error
  commitCreation()
  const code = error instanceof BookError ? error.code : 'BOOK_CREATION_RENDER_FAILED'
  const now = new Date()
  const stored = recordOf(run.confirmation)
  const confirmation =
    stored === null
      ? null
      : {
          ...stored,
          confirmedAt: now.toISOString(),
          confirmedByUserId: ctx.scope.userId,
        }
  const message = error instanceof Error ? error.message : '自由创作执行失败'
  try {
    await ctx.store.updateRun(bookScopeOf(ctx.scope), ctx.bookId, run.id, run.version, {
      status: 'failed',
      errorCode: code,
      confirmation,
      render: {
        stage,
        attempts: stored?.attempts ?? [],
        errorCode: code,
        errorMessage: message.slice(0, 300),
        ...extra,
      },
    })
  } catch (writeError) {
    if (writeError instanceof FreeClaimLost) throw writeError
    // 保留原始错误返回给调用方。
  }
  throw error
}

async function freshCapabilitySnapshot(ctx: CreationContext, profileKey: string) {
  const capabilities = await ctx.runtime.platform.listFreeCapabilities(ctx.scope)
  const current = capabilities.find((entry) => entry.profileKey === profileKey)
  if (current === undefined || !current.available) {
    throw new BookError('BOOK_CREATION_MODEL_UNAVAILABLE', '自由创作模型不可用，请更换模型或稍后重试。')
  }
  return freeModelSnapshot(current)
}

function modelSnapshotMatches(
  model: Record<string, unknown>,
  snapshot: ReturnType<typeof freeModelSnapshot>,
): boolean {
  if (snapshot.provider !== model.provider) return false
  if (snapshot.modelId !== model.modelId) return false
  if (snapshot.configVersion !== model.configVersion) return false
  return snapshot.displayName === model.displayName
}

async function ensureFreshSelection(
  ctx: CreationContext,
  run: CreationRunRecord,
): Promise<{
  profileKey: string
  billing: FreeBillingView
  expectedModel: NonNullable<ModelInvocationInput['expectedModel']>
}> {
  const model = recordOf(run.model)
  if (model === null || typeof model.profileKey !== 'string') {
    throw new BookError('BOOK_CREATION_MODEL_UNAVAILABLE', '自由创作模型不可用，请更换模型或稍后重试。')
  }
  const snapshot = await freshCapabilitySnapshot(ctx, model.profileKey)
  if (!modelSnapshotMatches(model, snapshot)) {
    throw confirmationInvalid('模型配置已变化，请重新确认模型与计费条件。')
  }
  const billing = await ctx.runtime.platform.freeBilling(ctx.scope, String(model.modelId))
  const storedBilling = recordOf(run.billing)
  if (billing.status === 'blocked' || storedBilling === null || storedBilling.digest !== billing.digest) {
    throw confirmationInvalid('计费条件已变化，请重新确认模型与计费条件。')
  }
  return {
    profileKey: model.profileKey,
    billing,
    expectedModel: { modelId: snapshot.modelId, configVersion: snapshot.configVersion },
  }
}

type Receipt = { invocationId: string; usage: Record<string, unknown> | null; userSha256: string }
type FragmentResult = Receipt & {
  film: FreeFilm
  output: FreeModelOutput
  attempts: Receipt[]
  sequence: string
}

async function pendingArtwork(ctx: CreationContext, run: CreationRunRecord, attempts: Receipt[]) {
  const id = run.render?.invocationId
  if (typeof id !== 'string') return null
  const model = run.model!
  const request = {
    resumeInvocationId: id,
    profileKey: String(model.profileKey),
    expectedModel: { modelId: String(model.modelId), configVersion: Number(model.configVersion) },
    billing: run.billing as FreeBillingView,
    idempotencyKey: `book-free-${run.id}${attempts.length ? '-repair' : ''}`,
    parameters: {},
    input: {},
  }
  try {
    const result = await ctx.runtime.platform.generateFreeText(ctx.scope, request)
    attempts.push({ invocationId: id, usage: result.usage, userSha256: String(run.render!.userSha256) })
    return result.text
  } catch (error) {
    if (error instanceof FreeInvocationPending) throw error
    return recordFreeFailure(ctx, run, attempts.length ? 'repair' : 'model', error, {
      invocationId: id,
      attempts,
    })
  }
}

async function requestArtwork(
  ctx: CreationContext,
  run: CreationRunRecord,
  input: ReturnType<typeof freeTextInput>['input'],
  attempts: Receipt[],
) {
  const repair = attempts.length === 1
  const userSha256 = createHash('sha256').update(input.messages[1]!.content, 'utf8').digest('hex')
  try {
    const quote = await ensureFreshSelection(ctx, run)
    const generated = await ctx.runtime.platform.generateFreeText(ctx.scope, {
      ...quote,
      idempotencyKey: `book-free-${run.id}${repair ? '-repair' : ''}`,
      parameters: {},
      input,
    })
    const { invocationId, usage } = generated
    attempts.push({ invocationId, usage, userSha256 })
    ctx.runtime.audit(ctx.scope, 'book_creation_free_model', ctx.bookId, {
      runId: run.id,
      invocationId,
      repair,
    })
    return generated.text
  } catch (error) {
    if (error instanceof FreeInvocationPending) {
      commitCreation()
      await ctx.store.updateRun(bookScopeOf(ctx.scope), ctx.bookId, run.id, run.version, {
        render: { stage: 'model-pending', invocationId: error.invocationId, attempts, userSha256 },
      })
      throw error
    }
    if (!repair && error instanceof BookError && error.code === 'BOOK_CREATION_CONFIRMATION_INVALID')
      throw error
    return recordFreeFailure(ctx, run, repair ? 'repair' : 'model', error, { ...attempts.at(-1), attempts })
  }
}

async function preflight(ctx: CreationContext, run: CreationRunRecord, text: string, lengths: number[]) {
  const output = parseFreeModelOutput(text, lengths)
  const duplicate = await duplicateOf(ctx, run, output.check.fingerprint)
  if (duplicate !== null) {
    throw new DuplicateArtwork(duplicate, output.check.fingerprint)
  }
  return output
}

class DuplicateArtwork extends BookError {
  constructor(
    readonly duplicateOf: string,
    readonly fingerprint: string,
  ) {
    super('BOOK_CREATION_FINGERPRINT_DUPLICATE', '画面结构与本书已完成作品重复，请重新构思。')
  }
}

function repairReason(error: unknown) {
  if (!(error instanceof BookError)) return null
  if (error.code === 'BOOK_CREATION_AST_REJECTED') return '创作代码无效。'
  if (error.code === 'BOOK_AI_INVALID_OUTPUT' || error instanceof DuplicateArtwork) return error.message
  return null
}

async function generateFragment(
  ctx: CreationContext,
  run: CreationRunRecord,
  prepared: FreePrepared,
  attempts: Receipt[],
  resumed: string | null,
): Promise<FragmentResult> {
  const design = run.confirmation!.reservation as FreeReservation
  const { input, lengths, visiblePages } = freeTextInput(
    ctx.loaded.detail.book.title,
    prepared.locked,
    run,
    design,
  )
  let request = input
  for (;;) {
    const answer = resumed ?? (await requestArtwork(ctx, run, request, attempts))
    checkCreation()
    resumed = null
    try {
      const output = await preflight(ctx, run, answer, lengths)
      return {
        output,
        ...attempts.at(-1)!,
        attempts,
        film: planFreeFilm(ctx.loaded.detail, prepared.draft, output, design),
        sequence: pageSequence(visiblePages, output.direction!.shots),
      }
    } catch (error) {
      const reason = repairReason(error)
      if (attempts.length === 1 && reason && answer.trim()) {
        request = correctedFreeInput(input, reason, answer)
        continue
      }
      const duplicate =
        error instanceof DuplicateArtwork
          ? { ast: { fingerprint: error.fingerprint }, duplicateOf: error.duplicateOf }
          : {}
      return recordFreeFailure(ctx, run, 'preflight', error, { ...duplicate, ...attempts.at(-1), attempts })
    }
  }
}

function nestedFingerprint(record: unknown, key: string): string | null {
  const outer = recordOf(record)
  if (outer === null) return null
  const inner = recordOf(outer[key])
  if (inner === null || typeof inner.fingerprint !== 'string') return null
  return inner.fingerprint
}

async function duplicateOf(
  ctx: CreationContext,
  run: CreationRunRecord,
  fingerprint: string,
): Promise<string | null> {
  const runs = await ctx.store.listRuns(bookScopeOf(ctx.scope), ctx.bookId, true)
  const existingRun = runs.find(
    (entry) =>
      entry.id !== run.id &&
      entry.status === 'completed' &&
      nestedFingerprint(entry.render, 'ast') === fingerprint,
  )
  if (existingRun !== undefined) return existingRun.id
  for (const draft of ctx.loaded.state.drafts) {
    for (const entry of draft.exports) {
      if (nestedFingerprint(entry.creation?.free, 'ast') === fingerprint) return entry.id
    }
  }
  return null
}

async function prepareFreeRender(ctx: CreationContext, run: CreationRunRecord): Promise<FreePrepared> {
  const { runtime, store, scope, loaded: current } = ctx
  const index = runtime.draftIndex(current.state, run.draftId)
  const source = current.state.drafts[index]!
  let stage = 'lock'
  try {
    const audio = lockableAudio(source)
    const timeline = await autoTimelineFor({ runtime, store, scope, loaded: current, draft: source, audio })
    // Keep the existing approval intact until this creation succeeds.
    const draft = buildLockedDraft(source, audio, timeline, new Date())
    stage = 'audio'
    const audioBytes = await verifiedSourceAudio(runtime.platform, runtime.callerOf(scope), audio)
    return { current, draft, locked: draft.locked!, audioBytes, index }
  } catch (error) {
    const failure =
      stage === 'audio' && error instanceof BookError && error.code === 'BOOK_RENDER_FAILED'
        ? new BookError('BOOK_CREATION_RENDER_FAILED', '配音文件校验失败，无法渲染自由创作。')
        : error
    return recordFreeFailure(ctx, run, stage, failure)
  }
}

async function renderFreeArtifact(
  input: FreeRenderContext,
  prepared: FreePrepared,
): Promise<{ rendered: FreeSandboxOutput; film: FreeFilm }> {
  try {
    const { ctx, film } = input
    if (!film?.length) throw new BookError('BOOK_CREATION_RENDER_FAILED', '缺少书页分镜。')
    const pages = await renderBookPages(
      ctx.runtime.bookAssets,
      bookGatewayContext(ctx.scope, ctx.bookId),
      prepared.current.detail,
      film.map((shot) => shot.scene.page),
    )
    const mix = await freeFilmSound(input, prepared, film)
    const rendered = await ctx.runtime.renderer.renderFreeFragment({
      film,
      pages,
      title: input.output.name,
      concept: input.output.concept,
      source: input.output.source,
      captions: prepared.locked.captions,
      frames: prepared.locked.frames,
      fps: prepared.locked.fps,
      width: STUDIO_WIDTH,
      height: STUDIO_HEIGHT,
      ...mix.track,
    })
    return { rendered, film: mix.film }
  } catch (error) {
    const code = error instanceof BookError ? error.code : 'BOOK_CREATION_RENDER_FAILED'
    return recordFreeFailure(input.ctx, input.run, 'sandbox', error, {
      timeout: code === 'BOOK_CREATION_TIMEOUT',
      scratchCleaned: true,
      publishableFiles: 0,
      ast: freeAstOf(input.output.check),
      usage: input.usage,
      invocationId: input.invocationId,
    })
  }
}

async function renderAndFinalizeFree(
  input: FreeRenderContext,
  prepared: FreePrepared,
): Promise<ConfirmedCreation> {
  const { rendered, film } = await renderFreeArtifact(input, prepared)
  return finalizeFreeRender({ ...input, film }, prepared, rendered)
}

export async function confirmFreeCreation(
  ctx: CreationContext,
  run: CreationRunRecord,
  body: CreationConfirmBody,
): Promise<ConfirmedCreation> {
  assertConfirmMatches(run, body)
  if (run.mode !== 'free') {
    throw new BookError('BOOK_CREATION_STATE_INVALID', '当前创作不需要自由创作确认。')
  }
  if (run.status === 'completed') return { loaded: ctx.loaded, run }
  if (run.status === 'failed') {
    throw new BookError('BOOK_CREATION_STATE_INVALID', '创作记录已结束，请重新发起自由创作。')
  }
  const recovered = await recoverFreeExport(ctx, run)
  if (recovered) return recovered
  if (!run.render?.invocationId) await ensureFreshSelection(ctx, run)
  return withFreeClaim(ctx, run, executeFree)
}

async function executeFree(ctx: CreationContext, run: CreationRunRecord) {
  const attempts = Array.isArray(run.render?.attempts) ? [...(run.render.attempts as Receipt[])] : []
  const resumed = await pendingArtwork(ctx, run, attempts)
  const prepared = await prepareFreeRender(ctx, run)
  const fragment = await generateFragment(ctx, run, prepared, attempts, resumed)
  const now = new Date()
  const stored = recordOf(run.confirmation) ?? {}
  const confirmation = {
    ...stored,
    attempts: fragment.attempts,
    pageSequence: fragment.sequence,
    confirmedAt: now.toISOString(),
    confirmedByUserId: ctx.scope.userId,
  }
  const brief = typeof run.plan.brief === 'string' ? run.plan.brief : ''
  return renderAndFinalizeFree(
    {
      ctx,
      run: { ...run, confirmation },
      output: fragment.output,
      film: fragment.film,
      confirmation,
      invocationId: fragment.invocationId,
      usage: fragment.usage,
      brief,
    },
    prepared,
  )
}
