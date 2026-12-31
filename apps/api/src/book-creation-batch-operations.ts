import { activeCreations } from './book-creation-stop.js'
import { batchOwned } from './book-creation-batch-lease.js'
import type { AccessResult } from './access-policy.js'
import type { CreationContext } from './book-creation-planner.js'
import { preplanBatch, itemRecordOf, batchDigestOf } from './book-creation-batch-preplan.js'
import { reconcileAwaiting, runBatchItems } from './book-creation-batch-runner.js'
import { casStats, creationWorkStatus } from './book-creation-cas.js'
import { creationScheduler, creationSchedulerStatus, estimateItemBytes } from './book-creation-scheduler.js'
import { creationRunView } from './book-creation-support.js'
import {
  batchKeyOf,
  batchRunning,
  findBatchOrThrow,
  isBatchLocked,
  withBatchLock,
  type BatchContext,
} from './book-creation-batch-sync.js'
import { BookError } from './books/errors.js'
import {
  parseCreationBatchBody,
  parseCreationBatchRetryBody,
  type CreationBatchBody,
} from './books/creation-api.js'
import {
  batchView,
  emptySummary,
  type BatchItemRecord,
  type CreationBatchRecord,
} from './books/creation-batch-types.js'
import { bookScopeOf } from './book-http-support.js'
import type { BookStudioRoute, BookStudioRuntime, LoadedStudio } from './book-studio-runtime.js'

type BatchServices = {
  runtime: BookStudioRuntime
  store: Awaited<ReturnType<BookStudioRuntime['database']['store']>>
  bookId: string
}

async function batchResponse(
  services: BatchServices,
  scope: CreationContext['scope'],
  batch: CreationBatchRecord,
): Promise<AccessResult> {
  const { runtime, store, bookId } = services
  const loaded = await runtime.loaded(store, scope, bookId)
  const book = await runtime.bookView(scope, loaded)
  const runs = await store.listRuns(bookScopeOf(scope), bookId)
  const removed = await store.removedRunIds(bookScopeOf(scope), bookId, batch.id)
  const items = batch.items.filter((item) => !item.runId || !removed.has(item.runId))
  const byId = new Map(runs.map((run) => [run.id, run]))
  const creations: Record<string, unknown>[] = []
  for (const item of items) {
    if (item.runId === null) continue
    const run = byId.get(item.runId)
    if (run !== undefined) creations.push(creationRunView(run))
  }
  return {
    status: 200,
    body: {
      status: 'ok',
      book,
      creations,
      batch: batchView({ ...batch, items }, creationScheduler().maxParallel, activeCreations(scope, bookId)),
    },
  }
}

function baseOf(
  runtime: BookStudioRuntime,
  store: BatchServices['store'],
  scope: CreationContext['scope'],
  bookId: string,
  batchId: string,
): BatchContext & { batchId: string } {
  return { runtime, store, scope, bookId, batchId }
}

function estimateFor(loaded: LoadedStudio, items: readonly BatchItemRecord[]): number {
  let total = 0
  for (const item of items) {
    const draft = loaded.state.drafts.find((entry) => entry.id === item.draftId)
    total += estimateItemBytes(draft?.audio?.byteSize)
  }
  return Math.max(1, total)
}

async function resumeStale(
  services: BatchServices,
  scope: CreationContext['scope'],
  batch: CreationBatchRecord,
): Promise<CreationBatchRecord> {
  const stale = batch.items.filter((item) => item.status === 'pending' || item.status === 'running')
  if (stale.length === 0) return batch
  const loaded = await services.runtime.loaded(services.store, scope, services.bookId)
  const release = await creationScheduler().reserve(estimateFor(loaded, stale))
  try {
    await runBatchItems(
      baseOf(services.runtime, services.store, scope, services.bookId, batch.id),
      batch,
      stale,
    )
  } finally {
    release()
  }
  return findBatchOrThrow(
    baseOf(services.runtime, services.store, scope, services.bookId, batch.id),
    batch.id,
  )
}

async function duplicateResult(
  services: BatchServices,
  scope: CreationContext['scope'],
  existing: CreationBatchRecord,
  digest: string,
): Promise<AccessResult> {
  if (existing.requestDigest !== digest) {
    throw new BookError('BOOK_CREATION_BATCH_CONFLICT', '批次编号已用于其他创作请求。')
  }
  if (batchOwned(existing)) return batchResponse(services, scope, existing)
  const base = baseOf(services.runtime, services.store, scope, services.bookId, existing.id)
  const batch = await resumeStale(services, scope, await reconcileAwaiting(base, existing))
  return batchResponse(services, scope, batch)
}

function newBatchRecord(input: {
  parsed: CreationBatchBody
  preplan: Awaited<ReturnType<typeof preplanBatch>>
  scope: CreationContext['scope']
  bookId: string
}): Parameters<BatchServices['store']['createBatch']>[1] {
  const { parsed, preplan, scope, bookId } = input
  const now = new Date().toISOString()
  const items = preplan.items.map((planned) => itemRecordOf({ planned, request: planned.request }))
  const summary = emptySummary(items.length, now)
  if (parsed.concurrency !== undefined) summary.requestedConcurrency = parsed.concurrency
  summary.concurrency = { ...creationScheduler().summary() }
  return {
    id: parsed.batchId,
    bookId,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'cy',
    status: 'running',
    enroll: parsed.enroll,
    requestDigest: preplan.digest,
    items,
    summary,
    createdByUserId: scope.userId,
  }
}

async function createAndRun(
  runtime: BookStudioRuntime,
  scope: CreationContext['scope'],
  bookId: string,
  parsed: CreationBatchBody,
  services: BatchServices,
): Promise<AccessResult> {
  const loaded = await runtime.loaded(services.store, scope, bookId)
  const ctx: CreationContext = { runtime, store: services.store, scope, loaded, bookId }
  const preplan = await preplanBatch(ctx, parsed)
  const release = await creationScheduler().reserve(preplan.estimateBytes)
  try {
    const batch = await services.store.createBatch(
      bookScopeOf(scope),
      newBatchRecord({ parsed, preplan, scope, bookId }),
    )
    await runBatchItems(baseOf(runtime, services.store, scope, bookId, batch.id), batch)
    const final = await findBatchOrThrow(baseOf(runtime, services.store, scope, bookId, batch.id), batch.id)
    runtime.audit(scope, 'book_creation_batch', bookId, {
      batchId: final.id,
      count: final.items.length,
      modes: final.items.map((item) => item.mode),
    })
    return batchResponse(services, scope, final)
  } finally {
    release()
  }
}

export async function creationBatchOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_batch', true, async (scope) => {
    runtime.requireBookId(bookId)
    const parsed = parseCreationBatchBody(body)
    const store = await runtime.database.store()
    const services: BatchServices = { runtime, store, bookId }
    const key = batchKeyOf(scope, bookId, parsed.batchId)
    return withBatchLock(key, async () => {
      const existing = await store.findBatch(bookScopeOf(scope), bookId, parsed.batchId)
      if (existing !== null) {
        return duplicateResult(services, scope, existing, batchDigestOf(parsed))
      }
      const maximum = creationScheduler().maxParallel
      if (parsed.concurrency !== undefined && parsed.concurrency > maximum) {
        throw new BookError('INVALID_BOOK_INPUT', `同时制作数量超出上限，当前最多 ${maximum} 条。`)
      }
      return createAndRun(runtime, scope, bookId, parsed, services)
    })
  })
}

export async function creationBatchGetOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  batchId: string,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_batch_get', false, async (scope) => {
    runtime.requireBookId(bookId)
    const store = await runtime.database.store()
    const base = baseOf(runtime, store, scope, bookId, batchId)
    const batch = await findBatchOrThrow(base, batchId)
    return batchResponse({ runtime, store, bookId }, scope, batch)
  })
}

function retryableItems(batch: CreationBatchRecord): BatchItemRecord[] {
  return batch.items.filter(
    (item) => item.status === 'failed' || item.status === 'pending' || item.status === 'running',
  )
}

type RetryInput = {
  runtime: BookStudioRuntime
  services: BatchServices
  scope: CreationContext['scope']
  bookId: string
  batchId: string
  requested: number[] | undefined
}

async function performRetry(input: RetryInput): Promise<AccessResult> {
  const { runtime, services, scope, bookId, batchId, requested } = input
  const { store } = services
  const base = baseOf(runtime, store, scope, bookId, batchId)
  const initial = await findBatchOrThrow(base, batchId)
  if (requested?.some((index) => !initial.items.some((item) => item.index === index))) {
    throw new BookError('INVALID_BOOK_INPUT', '请求参数不合法')
  }
  if (batchOwned(initial)) throw batchRunning()
  const removed = await store.removedRunIds(bookScopeOf(scope), bookId, batchId)
  const visible = initial.items.filter((item) => !item.runId || !removed.has(item.runId))
  if (requested?.some((index) => !visible.some((item) => item.index === index)))
    throw new BookError('BOOK_CREATION_RUN_NOT_FOUND', '创作记录不存在。')
  const batch = await reconcileAwaiting(base, initial, requested ?? visible.map((item) => item.index))
  const targets = retryableItems(batch).filter(
    (item) =>
      (!item.runId || !removed.has(item.runId)) &&
      (requested === undefined || requested.includes(item.index)),
  )
  if (targets.length === 0) return batchResponse(services, scope, batch)
  const loaded = await runtime.loaded(store, scope, bookId)
  const release = await creationScheduler().reserve(estimateFor(loaded, targets))
  try {
    await runBatchItems(base, batch, targets, true)
    const final = await findBatchOrThrow(base, batchId)
    runtime.audit(scope, 'book_creation_batch_retry', bookId, {
      batchId,
      indexes: targets.map((item) => item.index),
      retried: final.summary.retried - batch.summary.retried,
    })
    return batchResponse(services, scope, final)
  } finally {
    release()
  }
}

export async function creationBatchRetryOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  batchId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_batch_retry', true, async (scope) => {
    runtime.requireBookId(bookId)
    const parsed = parseCreationBatchRetryBody(body ?? {})
    const store = await runtime.database.store()
    const services: BatchServices = { runtime, store, bookId }
    const key = batchKeyOf(scope, bookId, batchId)
    if (isBatchLocked(key)) {
      throw batchRunning()
    }
    return withBatchLock(key, async () => {
      return performRetry({ runtime, services, scope, bookId, batchId, requested: parsed.items })
    })
  })
}

export async function creationBatchStatusOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_creation_batch_status', false, async (scope) => {
    runtime.requireBookId(bookId)
    const store = await runtime.database.store()
    const detail = await store.detail(bookScopeOf(scope), bookId)
    if (!detail) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
    return {
      status: 200,
      body: {
        status: 'ok',
        batchStatus: {
          scheduler: creationSchedulerStatus(),
          cas: await casStats(),
          ...(await creationWorkStatus()),
        },
      },
    }
  })
}
