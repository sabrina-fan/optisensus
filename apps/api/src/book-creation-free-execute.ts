import type { FreeBillingView } from './book-creation-billing.service.js'
import type { CreationConfirmBody } from './books/creation-api.js'
import { BookError } from './books/errors.js'
import { parseFreeModelOutput } from './books/creation-free.js'
import type { CreationRunRecord, FreeModelOutput } from './books/creation-types.js'
import { STUDIO_HEIGHT, STUDIO_WIDTH } from './books/studio.js'
import { bookScopeOf } from './book-http-support.js'
import type { FreeSandboxOutput } from './render/free-sandbox.js'
import { freeAstOf } from './book-creation-free-export.js'
import {
  finalizeFreeRender,
  type ConfirmedCreation,
  type FreePrepared,
  type FreeRenderContext,
} from './book-creation-free-finalize.js'
import type { CreationContext } from './book-creation-planner.js'
import { freeModelRecord } from './book-creation-planner.js'
import { freeModelSnapshot } from './book-creation-support.js'
import { verifiedSourceAudio } from './book-studio-finalize-support.js'
import { lockCore } from './book-studio-production-operations.js'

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
        errorCode: code,
        errorMessage: message.slice(0, 300),
        ...extra,
      },
    })
  } catch {
    // 保留原始错误返回给调用方。
  }
  throw error
}

async function freshCapabilitySnapshot(
  ctx: CreationContext,
  profileKey: string,
): Promise<Record<string, unknown>> {
  const capabilities = await ctx.runtime.platform.listFreeCapabilities(ctx.scope)
  const current = capabilities.find((entry) => entry.profileKey === profileKey)
  if (current === undefined || !current.available) {
    throw new BookError('BOOK_CREATION_MODEL_UNAVAILABLE', '自由创作模型不可用，请更换模型或稍后重试。')
  }
  return freeModelRecord(freeModelSnapshot(current))
}

function modelSnapshotMatches(model: Record<string, unknown>, snapshot: Record<string, unknown>): boolean {
  if (snapshot.provider !== model.provider) return false
  if (snapshot.modelId !== model.modelId) return false
  if (snapshot.configVersion !== model.configVersion) return false
  return snapshot.displayName === model.displayName
}

async function ensureFreshSelection(
  ctx: CreationContext,
  run: CreationRunRecord,
): Promise<{ profileKey: string; billing: FreeBillingView }> {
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
  return { profileKey: model.profileKey, billing }
}

type FragmentResult = {
  output: FreeModelOutput
  invocationId: string
  usage: Record<string, unknown> | null
}

async function generateFragment(
  ctx: CreationContext,
  run: CreationRunRecord,
  selection: Awaited<ReturnType<typeof ensureFreshSelection>>,
): Promise<FragmentResult> {
  const index = ctx.runtime.draftIndex(ctx.loaded.state, run.draftId)
  const draft = ctx.loaded.state.drafts[index]!
  const brief = typeof run.plan.brief === 'string' ? run.plan.brief : ''
  let generated: Awaited<ReturnType<typeof ctx.runtime.platform.generateFreeText>>
  try {
    generated = await ctx.runtime.platform.generateFreeText(ctx.scope, {
      profileKey: selection.profileKey,
      billing: selection.billing,
      idempotencyKey: `book-free-${run.id}`,
      parameters: {},
      input: {
        bookId: ctx.bookId,
        bookTitle: ctx.loaded.detail.book.title,
        draftId: draft.id,
        draftTitle: draft.title,
        brief,
        script: draft.script,
        category: draft.category,
        pageRefs: [...draft.pageRefs],
        tags: [...draft.tags],
      },
    })
  } catch (error) {
    if (error instanceof BookError && error.code === 'BOOK_CREATION_CONFIRMATION_INVALID') throw error
    return recordFreeFailure(ctx, run, 'model', error)
  }
  let output: FreeModelOutput
  try {
    output = parseFreeModelOutput(generated.text)
  } catch (error) {
    return recordFreeFailure(ctx, run, 'preflight', error, {
      invocationId: generated.invocationId,
    })
  }
  return { output, invocationId: generated.invocationId, usage: generated.usage }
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
  const runs = await ctx.store.listRuns(bookScopeOf(ctx.scope), ctx.bookId)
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

async function prepareFreeRender(input: FreeRenderContext): Promise<FreePrepared> {
  const { ctx, run } = input
  let current = input.loaded
  try {
    current = await lockCore(ctx.runtime, ctx.store, ctx.scope, current, run.draftId)
  } catch (error) {
    return recordFreeFailure(ctx, run, 'lock', error, {
      ast: freeAstOf(input.output.check),
    })
  }
  const index = ctx.runtime.draftIndex(current.state, run.draftId)
  const draft = current.state.drafts[index]!
  if (draft.locked === null || draft.audio === null) {
    return recordFreeFailure(
      ctx,
      run,
      'lock',
      new BookError('BOOK_CREATION_RENDER_FAILED', '配音锁定缺失，无法渲染自由创作。'),
    )
  }
  try {
    const audioBytes = await verifiedSourceAudio(
      ctx.runtime.platform,
      ctx.runtime.callerOf(ctx.scope),
      draft.audio,
    )
    return { current, draft, locked: draft.locked, audioBytes, index }
  } catch (error) {
    const wrapped =
      error instanceof BookError && error.code === 'BOOK_RENDER_FAILED'
        ? new BookError('BOOK_CREATION_RENDER_FAILED', '配音文件校验失败，无法渲染自由创作。')
        : error
    return recordFreeFailure(ctx, run, 'audio', wrapped)
  }
}

async function renderFreeArtifact(
  input: FreeRenderContext,
  prepared: FreePrepared,
): Promise<FreeSandboxOutput> {
  try {
    return await input.ctx.runtime.renderer.renderFreeFragment({
      title: input.output.name,
      concept: input.output.concept,
      source: input.output.source,
      captions: prepared.locked.captions,
      frames: prepared.locked.frames,
      fps: prepared.locked.fps,
      width: STUDIO_WIDTH,
      height: STUDIO_HEIGHT,
      audio: prepared.audioBytes,
      audioContentType: prepared.draft.audio!.contentType,
      audioFileName: prepared.draft.audio!.fileName,
    })
  } catch (error) {
    const code = error instanceof BookError ? error.code : 'BOOK_CREATION_RENDER_FAILED'
    return recordFreeFailure(input.ctx, input.run, 'sandbox', error, {
      timeout: code === 'BOOK_CREATION_TIMEOUT',
      scratchCleaned: true,
      publishableFiles: 0,
      ast: freeAstOf(input.output.check),
      invocationId: input.invocationId,
    })
  }
}

async function renderAndFinalizeFree(input: FreeRenderContext): Promise<ConfirmedCreation> {
  const prepared = await prepareFreeRender(input)
  const rendered = await renderFreeArtifact(input, prepared)
  return finalizeFreeRender(input, prepared, rendered)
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
  const selection = await ensureFreshSelection(ctx, run)
  const fragment = await generateFragment(ctx, run, selection)
  const duplicate = await duplicateOf(ctx, run, fragment.output.check.fingerprint)
  if (duplicate !== null) {
    return recordFreeFailure(
      ctx,
      run,
      'preflight',
      new BookError('BOOK_CREATION_FINGERPRINT_DUPLICATE', '画面结构与本书已完成作品重复，请重新构思。'),
      { ast: { fingerprint: fragment.output.check.fingerprint }, duplicateOf: duplicate },
    )
  }
  const now = new Date()
  const stored = recordOf(run.confirmation) ?? {}
  const confirmation = {
    ...stored,
    confirmedAt: now.toISOString(),
    confirmedByUserId: ctx.scope.userId,
  }
  const brief = typeof run.plan.brief === 'string' ? run.plan.brief : ''
  return renderAndFinalizeFree({
    ctx,
    run,
    loaded: ctx.loaded,
    output: fragment.output,
    confirmation,
    invocationId: fragment.invocationId,
    usage: fragment.usage,
    brief,
  })
}
