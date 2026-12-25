import type { AccessResult } from './access-policy.js'
import type { CreationContext } from './book-creation-planner.js'
import { preplanBatch, itemRecordOf, batchDigestOf } from './book-creation-batch-preplan.js'
import { runBatchItems } from './book-creation-batch-runner.js'
import { casStats, creationWorkStatus } from './book-creation-cas.js'
import { creationScheduler, creationSchedulerStatus, estimateItemBytes } from './book-creation-scheduler.js'
import { creationRunView } from './book-creation-support.js'
import {
  activeRunOf,
  batchKeyOf,
  clearActiveRun,
  findBatchOrThrow,
  isBatchActive,
  markBatchActive,
  mutateBatch,
  setActiveRun,
  unmarkBatchActive,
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
  const byId = new Map(runs.map((run) => [run.id, run]))
  const creations: Record<string, unknown>[] = []
  for (const item of batch.items) {
    if (item.runId === null) continue
    const run = byId.get(item.runId)
    if (run !== undefined) creations.push(creationRunView(run))
  }
  return {
    status: 200,
    body: { status: 'ok', book, creations, batch: batchView(batch) },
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

async function runActive(
  base: BatchContext & { batchId: string },
  targets?: readonly number[],
): Promise<void> {
  const key = batchKeyOf(base.scope, base.bookId, base.batchId)
  markBatchActive(key)
  const run = runBatchItems(base, targets)
  setActiveRun(
    key,
    run.catch(() => undefined),
  )
  try {
    await run
  } finally {
    unmarkBatchActive(key)
    clearActiveRun(key)
  }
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
    await runActive(
      baseOf(services.runtime, services.store, scope, services.bookId, batch.id),
      stale.map((item) => item.index),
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
  const key = batchKeyOf(scope, services.bookId, existing.id)
  const running = activeRunOf(key)
  if (running !== undefined) await running.catch(() => undefined)
  let batch = await findBatchOrThrow(
    baseOf(services.runtime, services.store, scope, services.bookId, existing.id),
    existing.id,
  )
  if (!isBatchActive(key)) batch = await resumeStale(services, scope, batch)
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
    await runActive(baseOf(runtime, services.store, scope, bookId, batch.id))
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

function retryReset(item: BatchItemRecord): BatchItemRecord {
  if (item.status !== 'failed') return { ...item }
  return {
    ...item,
    status: 'pending',
    runId: null,
    exportId: null,
    errorCode: null,
    errorMessage: null,
    stage: null,
    enroll: null,
    startedAt: null,
    finishedAt: null,
  }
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
  const batch = await findBatchOrThrow(base, batchId)
  if (requested?.some((index) => !batch.items.some((item) => item.index === index))) {
    throw new BookError('INVALID_BOOK_INPUT', '请求参数不合法')
  }
  const pool = retryableItems(batch)
  const targets = pool.filter((item) => requested === undefined || requested.includes(item.index))
  if (targets.length === 0) return batchResponse(services, scope, batch)
  const loaded = await runtime.loaded(store, scope, bookId)
  const release = await creationScheduler().reserve(estimateFor(loaded, targets))
  try {
    const targetSet = new Set(targets.map((item) => item.index))
    await mutateBatch(
      base,
      batchId,
      (items) => items.map((item) => (targetSet.has(item.index) ? retryReset(item) : { ...item })),
      { retried: targets.length },
    )
    await runActive(
      base,
      targets.map((item) => item.index),
    )
    const final = await findBatchOrThrow(base, batchId)
    runtime.audit(scope, 'book_creation_batch_retry', bookId, {
      batchId,
      indexes: targets.map((item) => item.index),
      retried: targets.length,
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
    if (isBatchActive(key)) {
      throw new BookError('BOOK_CREATION_BATCH_RUNNING', '批次仍在执行，请等待完成后再补交。')
    }
    return withBatchLock(key, async () => {
      if (isBatchActive(key)) {
        throw new BookError('BOOK_CREATION_BATCH_RUNNING', '批次仍在执行，请等待完成后再补交。')
      }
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
