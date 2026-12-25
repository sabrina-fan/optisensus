import type { CreationContext } from './book-creation-planner.js'
import { enrollBatchItem } from './book-creation-batch-enroll.js'
import { creationScheduler } from './book-creation-scheduler.js'
import { BookError } from './books/errors.js'
import type {
  BatchCasSummary,
  BatchItemRecord,
  BatchStatus,
  CreationBatchRecord,
} from './books/creation-batch-types.js'
import { statusOfItems, summariseBatch } from './books/creation-batch-types.js'
import { bookScopeOf } from './book-http-support.js'
import type { CreationRunRecord } from './books/creation-types.js'
import type { LoadedStudio } from './book-studio-runtime.js'

export type BatchContext = Pick<CreationContext, 'runtime' | 'store' | 'scope' | 'bookId'>

const MAX_CAS_ATTEMPTS = 5
const chains = new Map<string, Promise<unknown>>()
const activeBatches = new Set<string>()
const activeRuns = new Map<string, Promise<void>>()
const locks = new Map<string, Promise<unknown>>()

export function batchKeyOf(
  scope: { workspaceId: string; ownerNamespace: string },
  bookId: string,
  batchId: string,
): string {
  return `${scope.workspaceId}:${scope.ownerNamespace}:${bookId}:${batchId}`
}

function enqueue<T>(map: Map<string, Promise<unknown>>, key: string, task: () => Promise<T>): Promise<T> {
  const previous = map.get(key) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(task)
  const tracked = next.then(
    (value) => {
      if (map.get(key) === tracked) map.delete(key)
      return value
    },
    (error: unknown) => {
      if (map.get(key) === tracked) map.delete(key)
      throw error
    },
  )
  map.set(key, tracked)
  return tracked
}

export function withBatchLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  return enqueue(locks, key, task)
}

export function isBatchActive(key: string): boolean {
  return activeBatches.has(key)
}

export function activeRunOf(key: string): Promise<void> | undefined {
  return activeRuns.get(key)
}

export function setActiveRun(key: string, run: Promise<void>): void {
  activeRuns.set(key, run)
}

export function clearActiveRun(key: string): void {
  activeRuns.delete(key)
}

export function markBatchActive(key: string): void {
  activeBatches.add(key)
}

export function unmarkBatchActive(key: string): void {
  activeBatches.delete(key)
}

export type BatchMutationOptions = {
  retried?: number
  cas?: BatchCasSummary | null
  status?: BatchStatus
}

export async function findBatchOrThrow(ctx: BatchContext, batchId: string): Promise<CreationBatchRecord> {
  const found = await ctx.store.findBatch(bookScopeOf(ctx.scope), ctx.bookId, batchId)
  if (found === null) throw new BookError('BOOK_CREATION_BATCH_NOT_FOUND', '批量创作记录不存在。')
  return found
}

async function attemptMutation(input: {
  ctx: BatchContext
  batchId: string
  mutate: (items: readonly BatchItemRecord[]) => BatchItemRecord[]
  options: BatchMutationOptions
}): Promise<CreationBatchRecord | null> {
  const { ctx, batchId, mutate, options } = input
  const batch = await findBatchOrThrow(ctx, batchId)
  const items = mutate(batch.items)
  const now = new Date()
  const cas = options.cas === undefined ? batch.summary.cas : options.cas
  const summary = summariseBatch({
    items,
    previous: batch.summary,
    createdAt: batch.createdAt.toISOString(),
    now,
    concurrency: creationScheduler().summary(),
    cas,
  })
  if (options.retried !== undefined) summary.retried += options.retried
  return ctx.store.updateBatch(bookScopeOf(ctx.scope), ctx.bookId, batchId, batch.version, {
    items,
    summary,
    status: options.status ?? statusOfItems(items),
  })
}

export function mutateBatch(
  ctx: BatchContext,
  batchId: string,
  mutate: (items: readonly BatchItemRecord[]) => BatchItemRecord[],
  options: BatchMutationOptions = {},
): Promise<CreationBatchRecord> {
  const scope = bookScopeOf(ctx.scope)
  const key = `${scope.workspaceId}:${scope.ownerNamespace}:${ctx.bookId}:${batchId}`
  return enqueue(chains, key, async () => {
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      try {
        const updated = await attemptMutation({ ctx, batchId, mutate, options })
        if (updated !== null) return updated
      } catch (error) {
        if (error instanceof BookError && error.code === 'BOOK_CREATION_STATE_INVALID') continue
        throw error
      }
    }
    throw new BookError('BOOK_CREATION_STATE_INVALID', '批量创作记录更新冲突，请稍后重试。')
  })
}

export function replaceItem(
  items: readonly BatchItemRecord[],
  index: number,
  patch: Partial<BatchItemRecord>,
): BatchItemRecord[] {
  return items.map((item) => (item.index === index ? { ...item, ...patch } : { ...item }))
}

export async function syncConfirmedFreeBatch(input: {
  ctx: CreationContext
  run: CreationRunRecord
  confirmed: { loaded: LoadedStudio; run: CreationRunRecord }
}): Promise<void> {
  const { ctx, confirmed } = input
  if (ctx.scope === undefined || confirmed.run.batchId === null) return
  const base = {
    runtime: ctx.runtime,
    store: ctx.store,
    scope: ctx.scope,
    bookId: ctx.bookId,
    batchId: confirmed.run.batchId,
  }
  const batch = await ctx.store.findBatch(bookScopeOf(ctx.scope), ctx.bookId, confirmed.run.batchId)
  if (batch === null) return
  const item = batch.items.find(
    (entry) =>
      entry.runId === confirmed.run.id || (entry.runId === null && entry.index === confirmed.run.batchIndex),
  )
  if (item === undefined) return
  const exportId = confirmed.run.draftExportId ?? item.exportId
  const enroll = await enrollBatchItem({
    runtime: ctx.runtime,
    scope: ctx.scope,
    loaded: confirmed.loaded,
    draftId: confirmed.run.draftId,
    exportId: exportId ?? '',
    enrollEnabled: batch.enroll,
  })
  await mutateBatch(base, batch.id, (items) =>
    replaceItem(items, item.index, {
      status: 'completed',
      runId: confirmed.run.id,
      exportId,
      styleId: confirmed.run.styleId,
      layoutOption: confirmed.run.layoutOption,
      stage: 'completed',
      finishedAt: new Date().toISOString(),
      errorCode: null,
      errorMessage: null,
      enroll,
    }),
  )
}

export async function syncFailedFreeBatch(input: {
  ctx: CreationContext
  run: CreationRunRecord
}): Promise<void> {
  const { ctx, run } = input
  if (run.batchId === null) return
  const latest = await ctx.store.findRun(bookScopeOf(ctx.scope), ctx.bookId, run.id)
  if (latest === null || latest.status !== 'failed') return
  const batch = await ctx.store.findBatch(bookScopeOf(ctx.scope), ctx.bookId, run.batchId)
  if (batch === null) return
  const item = batch.items.find(
    (entry) => entry.runId === run.id || (entry.runId === null && entry.index === run.batchIndex),
  )
  if (item === undefined) return
  const render =
    latest.render !== null && typeof latest.render === 'object' && !Array.isArray(latest.render)
      ? latest.render
      : null
  const base = {
    runtime: ctx.runtime,
    store: ctx.store,
    scope: ctx.scope,
    bookId: ctx.bookId,
    batchId: batch.id,
  }
  await mutateBatch(base, batch.id, (items) =>
    replaceItem(items, item.index, {
      status: 'failed',
      runId: latest.id,
      errorCode: latest.errorCode ?? 'BOOK_CREATION_RENDER_FAILED',
      errorMessage: typeof render?.errorMessage === 'string' ? render.errorMessage : '自由创作执行失败',
      stage: typeof render?.stage === 'string' ? render.stage : 'confirm',
      finishedAt: new Date().toISOString(),
      enroll: null,
    }),
  )
}
