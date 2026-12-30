import { planFootage } from './book-creation-footage.js'
import { creationCatalogStyles } from './book-creation-catalog.ts'
import { createHash } from 'node:crypto'
import type { BookStore } from './book-store.js'
import type { LoadedStudio, ServiceScope } from './book-studio-runtime.js'
import type { BookStudioRuntime } from './book-studio-runtime.js'
import { BookError } from './books/errors.js'
import { canonicalJson } from './books/creation-free.js'
import { creationSourceOf } from './books/creation-follow.js'
import { resolveCreationPlan } from './books/creation-selection.js'
import type {
  CreationPlan,
  CreationRequest,
  CreationRunRecord,
  CreationStyleUse,
} from './books/creation-types.js'
import { randomHexId } from './books/studio.js'
import { bookScopeOf } from './book-http-support.js'
import type { FreeBillingView } from './book-creation-billing.service.js'
import {
  freeModelSnapshot,
  historyOfRuns,
  planRecordOf,
  type FreeModelView,
} from './book-creation-support.js'

export type CreationContext = {
  runtime: BookStudioRuntime
  store: BookStore
  scope: ServiceScope
  loaded: LoadedStudio
  bookId: string
}

export type CreationPlanResult = {
  plan: CreationPlan
  draftId: string
  runs: CreationRunRecord[]
}

export type FreeSelection = {
  model: FreeModelView
  billing: FreeBillingView
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function contextTextOf(
  mode: CreationRequest['mode'],
  draft: LoadedStudio['state']['drafts'][number],
): string {
  if (mode !== 'smart' && mode !== 'pick') return ''
  return [draft.title, draft.script, draft.tags.join(' '), draft.adaptation].join('\n')
}

function sourceOf(ctx: CreationContext, request: CreationRequest) {
  if (request.mode !== 'follow') return undefined
  const lookup = creationSourceOf(ctx.loaded.state.drafts, request.sourceExportId ?? '')
  if (!lookup.ok) throw new BookError(lookup.code, lookup.message)
  return lookup.source
}

function seedSourceOf(bookId: string, draftId: string, request: CreationRequest): string {
  // 仅改声音不应改变随机风格或镜头。
  const visual = { ...request.original }
  delete visual.soundProfile
  delete visual.soundOnline
  delete visual.footageProjectId
  return canonicalJson({ bookId, draftId, request: visual })
}

export type PlanOverrides = {
  styles?: Awaited<ReturnType<typeof creationCatalogStyles>>
  runs?: CreationRunRecord[]
  extraBatchUsed?: readonly CreationStyleUse[]
}

async function selectionStyles(
  ctx: CreationContext,
  mode: CreationRequest['mode'],
  cached: PlanOverrides['styles'],
) {
  if (mode === 'free' || mode === 'follow') return {}
  const catalog = cached ?? (await creationCatalogStyles(ctx.runtime, ctx.scope))
  return { styles: mode === 'pick' ? catalog.styles : catalog.automatic }
}

export async function planForRequest(
  ctx: CreationContext,
  draftId: string,
  request: CreationRequest,
  overrides: PlanOverrides = {},
): Promise<CreationPlanResult> {
  const index = ctx.runtime.draftIndex(ctx.loaded.state, draftId)
  const draft = ctx.loaded.state.drafts[index]!
  const runs = overrides.runs ?? (await ctx.store.listRuns(bookScopeOf(ctx.scope), ctx.bookId, true))
  const source = sourceOf(ctx, request)
  const { history, batchUsed } = historyOfRuns(runs, request, draft)
  const plan = resolveCreationPlan({
    ...(await selectionStyles(ctx, request.mode, overrides.styles)),
    request,
    seedSource: seedSourceOf(ctx.bookId, draft.id, request),
    history,
    batchUsed: [...batchUsed, ...(overrides.extraBatchUsed ?? [])],
    contextText: contextTextOf(request.mode, draft),
    ...(source === undefined ? {} : { source }),
  })
  await planFootage(ctx, draft, plan)
  return { plan, draftId: draft.id, runs }
}

function freeModelRecord(model: FreeModelView): Record<string, unknown> {
  return {
    ...model,
    capabilities: [...model.capabilities],
    authorization: { ...model.authorization },
  }
}

export function billingRecord(billing: FreeBillingView): Record<string, unknown> {
  return {
    ...billing,
    terms: billing.terms.map((term) => ({ ...term })),
  }
}

export async function freeSelectionFor(
  ctx: CreationContext,
  request: CreationRequest,
): Promise<FreeSelection> {
  const capabilities = await ctx.runtime.platform.listFreeCapabilities(ctx.scope)
  const candidates = capabilities.filter(
    (entry) =>
      entry.available && (request.profileKey === undefined || entry.profileKey === request.profileKey),
  )
  for (const selected of candidates.sort((a, b) => a.profileKey.localeCompare(b.profileKey))) {
    const model = freeModelSnapshot(selected)
    const billing = await ctx.runtime.platform.freeBilling(ctx.scope, model.modelId)
    if (billing.status !== 'blocked') return { model, billing }
  }
  throw new BookError('BOOK_CREATION_MODEL_UNAVAILABLE', '自由创作模型不可用，请更换模型或稍后重试。')
}

function confirmationDigestOf(input: {
  bookId: string
  draftId: string
  request: CreationRequest
  plan: CreationPlan
  model: FreeModelView
  billing: FreeBillingView
}): string {
  return sha256(
    canonicalJson({
      bookId: input.bookId,
      draftId: input.draftId,
      request: input.request.original,
      plan: planRecordOf(input.plan),
      model: freeModelRecord(input.model),
      billing: billingRecord(input.billing),
    }),
  )
}

function confirmationRecordOf(digest: string, now: Date): Record<string, unknown> {
  return {
    id: `bcf_${randomHexId()}`,
    digest,
    createdAt: now.toISOString(),
    confirmedAt: null,
    confirmedByUserId: null,
  }
}

export async function prepareFreeRun(
  ctx: CreationContext,
  draftId: string,
  request: CreationRequest,
  kind: 'single' | 'batch',
  options: { plan?: CreationPlan; runId?: string } = {},
): Promise<CreationRunRecord> {
  const planned =
    options.plan === undefined
      ? await planForRequest(ctx, draftId, request)
      : {
          plan: options.plan,
          draftId: ctx.loaded.state.drafts[ctx.runtime.draftIndex(ctx.loaded.state, draftId)]!.id,
        }
  const selection = await freeSelectionFor(ctx, request)
  const now = new Date()
  const digest = confirmationDigestOf({
    bookId: ctx.bookId,
    draftId: planned.draftId,
    request,
    plan: planned.plan,
    model: selection.model,
    billing: selection.billing,
  })
  const plan = planned.plan
  return ctx.store.createRun(bookScopeOf(ctx.scope), {
    id: options.runId ?? `bcr_${randomHexId()}`,
    bookId: ctx.bookId,
    workspaceId: ctx.scope.workspaceId,
    ownerNamespace: ctx.scope.ownerNamespace,
    workbench: 'cy',
    draftId: planned.draftId,
    kind,
    mode: 'free',
    status: 'awaiting-confirmation',
    batchId: request.batchId ?? null,
    batchIndex: request.batchIndex ?? null,
    request: { ...request.original },
    plan: planRecordOf(plan),
    model: freeModelRecord(selection.model),
    billing: billingRecord(selection.billing),
    confirmation: confirmationRecordOf(digest, now),
    render: null,
    styleId: plan.styleId,
    layoutOption: plan.layout,
    sourceExportId: null,
    draftExportId: null,
    errorCode: null,
    createdByUserId: ctx.scope.userId,
  })
}
