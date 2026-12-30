import { creationCatalogStyles } from './book-creation-catalog.ts'
import type { CreationBatchBody } from './books/creation-api.js'
import { canonicalJson } from './books/creation-free.js'
import type { CreationPlan, CreationRequest, CreationStyleUse } from './books/creation-types.js'
import type { CreationContext, PlanOverrides } from './book-creation-planner.js'
import { freeSelectionFor, planForRequest } from './book-creation-planner.js'
import { planRecordOf } from './book-creation-support.js'
import { estimateItemBytes } from './book-creation-scheduler.js'
import { sha256Hex } from './book-http-support.js'
import { bookScopeOf } from './book-http-support.js'

export type PlannedBatchItem = {
  index: number
  draftId: string
  mode: CreationPlan['mode']
  request: CreationRequest
  plan: CreationPlan
}

export type BatchPreplan = {
  items: PlannedBatchItem[]
  digest: string
  estimateBytes: number
}

export function batchDigestOf(body: CreationBatchBody): string {
  return sha256Hex(
    Buffer.from(
      canonicalJson({
        enroll: body.enroll,
        ...(body.concurrency !== undefined && { concurrency: body.concurrency }),
        items: body.items.map((item) => ({
          draftId: item.draftId,
          request: item.request.original,
        })),
      }),
    ),
  )
}

function accumulate(plan: CreationPlan, batchUsed: CreationStyleUse[]): void {
  if (plan.mode === 'free') return
  batchUsed.push({ styleId: plan.styleId, layoutName: plan.layoutName })
}

async function preplanOne(input: {
  ctx: CreationContext
  item: CreationBatchBody['items'][number]
  index: number
  overrides: PlanOverrides
}): Promise<{ planned: PlannedBatchItem; draftBytes: number }> {
  const { ctx, item, index, overrides } = input
  const planned = await planForRequest(ctx, item.draftId, item.request, overrides)
  if (item.request.mode === 'free') await freeSelectionFor(ctx, item.request)
  const draft = ctx.loaded.state.drafts[ctx.runtime.draftIndex(ctx.loaded.state, planned.draftId)]!
  return {
    planned: {
      index,
      draftId: planned.draftId,
      mode: planned.plan.mode,
      request: item.request,
      plan: planned.plan,
    },
    draftBytes: draft.audio?.byteSize ?? 0,
  }
}

export async function preplanBatch(ctx: CreationContext, body: CreationBatchBody): Promise<BatchPreplan> {
  const runs = await ctx.store.listRuns(bookScopeOf(ctx.scope), ctx.bookId, true)
  const catalog = body.items.some(({ request }) => request.mode !== 'free' && request.mode !== 'follow')
    ? { styles: await creationCatalogStyles(ctx.runtime, ctx.scope) }
    : {}
  const batchUsed: CreationStyleUse[] = []
  const items: PlannedBatchItem[] = []
  let estimateBytes = 0
  for (const [offset, item] of body.items.entries()) {
    const result = await preplanOne({
      ctx,
      item,
      index: offset + 1,
      overrides: { ...catalog, runs, extraBatchUsed: batchUsed },
    })
    items.push(result.planned)
    estimateBytes += estimateItemBytes(result.draftBytes)
    accumulate(result.planned.plan, batchUsed)
  }
  return { items, digest: batchDigestOf(body), estimateBytes }
}

export function itemRecordOf(input: {
  planned: PlannedBatchItem
  request: CreationRequest
}): import('./books/creation-batch-types.js').BatchItemRecord {
  return {
    index: input.planned.index,
    draftId: input.planned.draftId,
    mode: input.planned.mode,
    status: 'pending',
    runId: null,
    styleId: null,
    layoutOption: null,
    exportId: null,
    plan: planRecordOf(input.planned.plan),
    request: { ...input.request.original },
    errorCode: null,
    errorMessage: null,
    stage: null,
    attempts: 0,
    enroll: null,
    startedAt: null,
    finishedAt: null,
  }
}
