import { activeCreations } from './book-creation-stop.js'
import { creationScheduler } from './book-creation-scheduler.js'
import type { AccessResult } from './access-policy.js'
import { mutateBatch, type BatchContext } from './book-creation-batch-sync.js'
import { bookScopeOf } from './book-http-support.js'
import type { BookStudioRoute, BookStudioRuntime } from './book-studio-runtime.js'
import { batchView, type CreationBatchRecord } from './books/creation-batch-types.js'
import { BookError } from './books/errors.js'

async function visibleBatch(ctx: BatchContext, batch: CreationBatchRecord) {
  const removed = await ctx.store.removedRunIds(bookScopeOf(ctx.scope), ctx.bookId, batch.id)
  return batchView(
    { ...batch, items: batch.items.filter((item) => !item.runId || !removed.has(item.runId)) },
    creationScheduler().maxParallel,
    activeCreations(ctx.scope, ctx.bookId),
  )
}

export function creationBatchListOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_batch_list', false, async (scope) => {
    runtime.requireBookId(bookId)
    const store = await runtime.database.store()
    const owner = bookScopeOf(scope)
    if (!(await store.detail(owner, bookId))) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
    const records = await store.listBatches(owner, bookId)
    const batches = await Promise.all(
      records.map((batch) => visibleBatch({ runtime, store, bookId, scope }, batch)),
    )
    return { status: 200, body: { status: 'ok', batches } }
  })
}

export function creationBatchCancelOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  batchId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_batch_cancel_pending', true, async (scope) => {
    runtime.requireBookId(bookId)
    if (typeof body !== 'object' || body === null || Array.isArray(body) || Object.keys(body).length)
      throw new BookError('INVALID_BOOK_INPUT', '取消排队项无需额外参数。')
    const store = await runtime.database.store()
    const ctx = { runtime, store, bookId, scope }
    let cancelled = 0
    // 与出队共用版本检查。每次冲突后按新快照重新计算，不等待整批执行锁。
    const updated = await mutateBatch(ctx, batchId, (items) => {
      cancelled = 0
      const finishedAt = new Date().toISOString()
      const next = items.map((item) => {
        if (item.status !== 'pending' || item.runId !== null) return item
        cancelled++
        return { ...item, status: 'cancelled' as const, stage: 'cancelled', finishedAt }
      })
      return cancelled ? next : items
    })
    if (cancelled) runtime.audit(scope, 'book_creation_batch_cancel_pending', bookId, { batchId, cancelled })
    return { status: 200, body: { status: 'ok', batch: await visibleBatch(ctx, updated), cancelled } }
  })
}
