import type { CreationContext } from './book-creation-planner.js'
import { enrollBatchItem } from './book-creation-batch-enroll.js'
import { findCreationEnrollment } from './book-creation-enroll.js'
import { creationScheduler } from './book-creation-scheduler.js'
import { BookError } from './books/errors.js'
import type {
  BatchCasSummary,
  BatchEnrollView,
  BatchItemRecord,
  BatchLease,
  BatchStatus,
  CreationBatchRecord,
} from './books/creation-batch-types.js'
import { statusOfItems, summariseBatch } from './books/creation-batch-types.js'
import { bookScopeOf } from './book-http-support.js'
import type { CreationRunRecord } from './books/creation-types.js'
import type { LoadedStudio } from './book-studio-runtime.js'

export type BatchContext = Pick<CreationContext, 'runtime' | 'store' | 'scope' | 'bookId'> & {
  leaseToken?: string
}

const MAX_CAS_ATTEMPTS = 5
const chains = new Map<string, Promise<unknown>>()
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

export function isBatchLocked(key: string): boolean {
  return locks.has(key)
}

export type BatchMutationOptions = {
  reuseOnly?: boolean
  expectedVersion?: number
  lease?: BatchLease | null
  retried?: number
  cas?: BatchCasSummary | null
  status?: BatchStatus
}

export async function findBatchOrThrow(ctx: BatchContext, batchId: string): Promise<CreationBatchRecord> {
  const found = await ctx.store.findBatch(bookScopeOf(ctx.scope), ctx.bookId, batchId)
  if (found === null) throw new BookError('BOOK_CREATION_BATCH_NOT_FOUND', '批量创作记录不存在。')
  if (ctx.leaseToken !== undefined) {
    const lease = found.summary.lease
    if (lease?.token !== ctx.leaseToken || lease.expiresAt <= Date.now()) throw batchRunning()
  }
  return found
}

export function batchRunning() {
  return new BookError('BOOK_CREATION_BATCH_RUNNING', '批次仍在执行，请等待完成后再补交。')
}

async function attemptMutation(input: {
  ctx: BatchContext
  batchId: string
  mutate: (items: readonly BatchItemRecord[]) => readonly BatchItemRecord[]
  options: BatchMutationOptions
}): Promise<CreationBatchRecord | null> {
  const { ctx, batchId, mutate, options } = input
  const batch = await findBatchOrThrow(ctx, batchId)
  if (options.expectedVersion !== undefined && batch.version !== options.expectedVersion) throw batchRunning()
  if (options.lease !== undefined) {
    const summary = { ...batch.summary }
    if (options.lease === null) delete summary.lease
    else summary.lease = options.lease
    return ctx.store.updateBatch(bookScopeOf(ctx.scope), ctx.bookId, batchId, batch.version, { summary })
  }
  const items = mutate(batch.items)
  if (items === batch.items) return batch
  if (options.reuseOnly) {
    // 复用交接不重新计时，也不改变批次状态、租约或统计。
    return ctx.store.updateBatch(bookScopeOf(ctx.scope), ctx.bookId, batchId, batch.version, {
      items: [...items],
    })
  }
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
    items: [...items],
    summary,
    status: options.status ?? statusOfItems(items),
  })
}

export function mutateBatch(
  ctx: BatchContext,
  batchId: string,
  mutate: (items: readonly BatchItemRecord[]) => readonly BatchItemRecord[],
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
  expected: Pick<BatchItemRecord, 'index' | 'runId' | 'status'>,
  patch: Partial<BatchItemRecord>,
): readonly BatchItemRecord[] {
  const current = items.find((item) => item.index === expected.index)
  if (
    !current ||
    current.runId !== expected.runId ||
    current.status === 'completed' ||
    current.status === 'cancelled'
  )
    return items
  if (current.status !== expected.status && patch.status !== 'completed') return items
  return items.map((item) => (item === current ? { ...item, ...patch } : item))
}

function matchesFirstEnrollment(item: BatchItemRecord, enrollment: BatchEnrollView): boolean {
  const first = item.enroll
  return (
    first?.status === 'enrolled' &&
    !first.reused &&
    first.handoffId === enrollment.handoffId &&
    first.projectId === enrollment.projectId
  )
}

function confirmedExport(item: BatchItemRecord, loaded: LoadedStudio, run: CreationRunRecord) {
  if (item.draftId !== run.draftId || item.exportId !== run.draftExportId) return
  const draft = loaded.state.drafts.find((entry) => entry.id === item.draftId)
  return draft?.exports.find((entry) => entry.id === item.exportId)
}

async function syncReusedEnrollment(
  ctx: BatchContext,
  batch: CreationBatchRecord,
  item: BatchItemRecord,
  confirmed: { loaded: LoadedStudio; run: CreationRunRecord },
): Promise<void> {
  if (!batch.enroll || item.enroll?.status !== 'enrolled' || item.enroll.reused) return
  const exported = confirmedExport(item, confirmed.loaded, confirmed.run)
  if (!exported) return
  const enroll = await findCreationEnrollment(await ctx.runtime.database.deliveryStore(), ctx.scope, exported)
  if (!enroll || !matchesFirstEnrollment(item, enroll)) return
  await mutateBatch(
    ctx,
    batch.id,
    (items) => {
      const current = items.find((entry) => entry.index === item.index)
      if (
        !current ||
        current.status !== 'completed' ||
        current.runId !== item.runId ||
        current.exportId !== item.exportId ||
        current.draftId !== item.draftId ||
        !matchesFirstEnrollment(current, enroll)
      )
        return items
      return items.map((entry) => (entry === current ? { ...entry, enroll } : entry))
    },
    { reuseOnly: true },
  )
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
  const item = batch.items.find((entry) => entry.runId === confirmed.run.id)
  if (item === undefined || item.status === 'cancelled') return
  if (item.status === 'completed') return syncReusedEnrollment(base, batch, item, confirmed)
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
    replaceItem(items, item, {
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
  const item = batch.items.find((entry) => entry.runId === run.id)
  if (item === undefined || item.status === 'completed') return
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
    replaceItem(items, item, {
      status: latest.errorCode === 'BOOK_CREATION_STOPPED' ? 'cancelled' : 'failed',
      runId: latest.id,
      errorCode: latest.errorCode ?? 'BOOK_CREATION_RENDER_FAILED',
      errorMessage: typeof render?.errorMessage === 'string' ? render.errorMessage : '自由创作执行失败',
      stage: typeof render?.stage === 'string' ? render.stage : 'confirm',
      finishedAt: new Date().toISOString(),
      enroll: null,
    }),
  )
}
