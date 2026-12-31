import { requirePlannedStyle } from './book-creation-catalog.js'
import { withBatchLease } from './book-creation-batch-lease.js'
import type { LoadedStudio } from './book-studio-runtime.js'
import { randomHexId } from './books/studio.js'
import {
  effectiveConcurrency,
  type BatchItemRecord,
  type CreationBatchRecord,
} from './books/creation-batch-types.js'
import type { CreationPlan, CreationRunRecord } from './books/creation-types.js'
import { normalizeCreationRequest } from './books/creation-request.js'
import { BookError } from './books/errors.js'
import { casStats } from './book-creation-cas.js'
import { executeNonFreeCreation } from './book-creation-execute.js'
import { planFromRecord } from './book-creation-support.js'
import { prepareFreeRun } from './book-creation-planner.js'
import { creationScheduler } from './book-creation-scheduler.js'
import { enrollBatchItem } from './book-creation-batch-enroll.js'
import {
  findBatchOrThrow,
  mutateBatch,
  replaceItem,
  syncFailedFreeBatch,
  type BatchContext,
} from './book-creation-batch-sync.js'
import { bookScopeOf } from './book-http-support.js'

export type BatchRunBase = BatchContext & { batchId: string }

type ItemPlan = { plan: CreationPlan | null }

type FailureRender = { errorMessage?: unknown; stage?: unknown }

function renderRecordOf(run: CreationRunRecord | null): FailureRender | null {
  const render = run?.render
  if (typeof render !== 'object' || render === null || Array.isArray(render)) return null
  return render as FailureRender
}

function failureCodeOf(error: unknown, run: CreationRunRecord | null): string {
  const code = run?.errorCode
  if (code !== null && code !== undefined) return code
  return error instanceof BookError ? error.code : 'BOOK_CREATION_RENDER_FAILED'
}

function failureMessageOf(error: unknown, render: FailureRender | null): string {
  if (typeof render?.errorMessage === 'string') return render.errorMessage
  return error instanceof Error ? error.message : '创作执行失败'
}

function failureStageOf(render: FailureRender | null): string {
  return typeof render?.stage === 'string' ? render.stage : 'execute'
}

function failureEvidence(
  error: unknown,
  run: CreationRunRecord | null,
): {
  errorCode: string
  errorMessage: string
  stage: string
} {
  const render = renderRecordOf(run)
  return {
    errorCode: failureCodeOf(error, run),
    errorMessage: failureMessageOf(error, render).slice(0, 300),
    stage: failureStageOf(render),
  }
}

async function recoverConfirmation(
  base: BatchRunBase,
  item: BatchItemRecord,
  run: CreationRunRecord | null,
  loaded: LoadedStudio,
): Promise<boolean> {
  if (item.status === 'awaiting-confirmation' && run?.status === 'failed') {
    await syncFailedFreeBatch({ ctx: { ...base, loaded }, run })
    return true
  }
  if (run?.status !== 'awaiting-confirmation' || item.mode !== 'free') return false
  if (item.status !== 'awaiting-confirmation') {
    await mutateBatch(base, base.batchId, (items) =>
      replaceItem(items, item, {
        status: 'awaiting-confirmation',
        styleId: run.styleId ?? item.styleId,
        layoutOption: run.layoutOption ?? item.layoutOption,
        stage: 'awaiting-confirmation',
        finishedAt: null,
        errorCode: null,
        errorMessage: null,
      }),
    )
  }
  return true
}

export async function reconcileAwaiting(
  base: BatchRunBase,
  batch: CreationBatchRecord,
  requested?: readonly number[],
): Promise<CreationBatchRecord> {
  const awaiting = batch.items.filter(
    (item) =>
      item.status === 'awaiting-confirmation' && (requested === undefined || requested.includes(item.index)),
  )
  if (awaiting.length === 0) return batch
  const removed = await base.store.removedRunIds(bookScopeOf(base.scope), base.bookId, batch.id)
  for (const item of awaiting)
    if (!item.runId || !removed.has(item.runId)) await recoveredItem(base, item, batch)
  return findBatchOrThrow(base, batch.id)
}

function existingExport(loaded: LoadedStudio, item: BatchItemRecord) {
  const draft = loaded.state.drafts.find((entry) => entry.id === item.draftId)
  return draft?.exports.find((entry) => entry.creation?.runId === item.runId)
}

async function recoveredItem(
  base: BatchRunBase,
  item: BatchItemRecord,
  batch: CreationBatchRecord,
): Promise<boolean> {
  if (item.runId === null) return false
  const scope = bookScopeOf(base.scope)
  const run = await base.store.findRun(scope, base.bookId, item.runId)
  if (run?.errorCode === 'BOOK_CREATION_STOPPED') {
    await mutateBatch(base, batch.id, (items) =>
      replaceItem(items, item, {
        status: 'cancelled',
        stage: 'stopped',
        errorCode: run.errorCode,
        errorMessage: '已停止自动出片，原素材已保留。',
        finishedAt: run.updatedAt.toISOString(),
      }),
    )
    return true
  }
  const loaded = await base.runtime.loaded(base.store, base.scope, base.bookId)
  const product = existingExport(loaded, item)
  if (product?.creation) {
    await completeRun(base, run, product.id)
    await finishItem(base, item, batch, loaded, {
      exportId: product.id,
      styleId: product.creation.styleId,
      layoutOption: product.creation.layout,
    })
  } else if (run?.status === 'completed') {
    await finishItem(base, item, batch, loaded, {
      exportId: run.draftExportId,
      styleId: run.styleId ?? item.styleId,
      layoutOption: run.layoutOption ?? item.layoutOption,
    })
  } else {
    return recoverConfirmation(base, item, run, loaded)
  }
  return true
}

async function completeRun(base: BatchRunBase, run: CreationRunRecord | null, exportId: string) {
  // 成片先于运行记录落盘。修复待确认记录，避免同一成片再次发起自由创作。
  if (run && run.status !== 'completed') {
    await base.store.updateRun(bookScopeOf(base.scope), base.bookId, run.id, run.version, {
      status: 'completed',
      draftExportId: exportId,
      errorCode: null,
    })
  }
}

async function finishItem(
  base: BatchRunBase,
  item: BatchItemRecord,
  batch: CreationBatchRecord,
  loaded: LoadedStudio,
  result: Pick<BatchItemRecord, 'exportId' | 'styleId' | 'layoutOption'>,
) {
  await findBatchOrThrow(base, base.batchId)
  const enroll =
    item.enroll ??
    (await enrollBatchItem({
      runtime: base.runtime,
      scope: base.scope,
      loaded,
      draftId: item.draftId,
      exportId: result.exportId ?? '',
      enrollEnabled: batch.enroll,
    }))
  await mutateBatch(base, base.batchId, (items) =>
    replaceItem(items, item, {
      status: 'completed',
      ...result,
      stage: 'completed',
      finishedAt: item.finishedAt ?? new Date().toISOString(),
      errorCode: null,
      errorMessage: null,
      enroll,
    }),
  )
}

async function startItem(
  base: BatchRunBase,
  item: BatchItemRecord,
  plan: CreationPlan | null,
  retry: boolean,
): Promise<string | null> {
  const runId = `bcr_${randomHexId()}`
  const now = new Date().toISOString()
  const claimed = await mutateBatch(
    base,
    base.batchId,
    (items) =>
      replaceItem(items, item, {
        status: 'running',
        runId,
        attempts: item.attempts + 1,
        startedAt: now,
        finishedAt: null,
        errorCode: null,
        errorMessage: null,
        stage: 'running',
        exportId: null,
        enroll: null,
        styleId: plan?.styleId ?? item.styleId,
        layoutOption: plan?.layout ?? item.layoutOption,
      }),
    { retried: retry ? 1 : 0 },
  )
  return claimed.items.some((entry) => entry.runId === runId) ? runId : null
}

async function failItem(
  base: BatchRunBase,
  item: BatchItemRecord,
  runId: string,
  plan: CreationPlan | null,
  error: unknown,
): Promise<void> {
  const run = await base.store.findRun(bookScopeOf(base.scope), base.bookId, runId)
  const evidence = failureEvidence(error, run)
  await mutateBatch(base, base.batchId, (items) =>
    replaceItem(
      items,
      { index: item.index, runId, status: 'running' },
      {
        status: evidence.errorCode === 'BOOK_CREATION_STOPPED' ? 'cancelled' : 'failed',
        runId,
        errorCode: evidence.errorCode,
        errorMessage: evidence.errorMessage,
        stage: evidence.stage,
        finishedAt: new Date().toISOString(),
        styleId: plan?.styleId ?? item.styleId,
        layoutOption: plan?.layout ?? item.layoutOption,
      },
    ),
  )
}

function planOrNull(item: BatchItemRecord): ItemPlan {
  if (item.plan === null) return { plan: null }
  try {
    return { plan: planFromRecord(item.plan) }
  } catch {
    return { plan: null }
  }
}

async function runNonFree(
  base: BatchRunBase,
  item: BatchItemRecord,
  batch: CreationBatchRecord,
  runId: string,
  plan: CreationPlan,
): Promise<void> {
  try {
    const request = normalizeCreationRequest({ ...item.request })
    const loaded = await base.runtime.loaded(base.store, base.scope, base.bookId)
    await findBatchOrThrow(base, base.batchId)
    await requirePlannedStyle(base.runtime, base.scope, plan)
    const executed = await executeNonFreeCreation({ ...base, loaded }, item.draftId, request, 'batch', {
      plan,
      runId,
    })
    await finishItem(
      base,
      { ...item, runId, status: 'running', enroll: null, finishedAt: null },
      batch,
      executed.loaded,
      {
        exportId: executed.run.draftExportId,
        styleId: plan.styleId,
        layoutOption: plan.layout,
      },
    )
  } catch (error) {
    await failItem(base, item, runId, plan, error)
  }
}

async function runFree(
  base: BatchRunBase,
  item: BatchItemRecord,
  runId: string,
  plan: CreationPlan,
): Promise<void> {
  try {
    const request = normalizeCreationRequest({ ...item.request })
    const loaded = await base.runtime.loaded(base.store, base.scope, base.bookId)
    await prepareFreeRun({ ...base, loaded }, item.draftId, request, 'batch', { plan, runId })
    await mutateBatch(base, base.batchId, (items) =>
      replaceItem(
        items,
        { index: item.index, runId, status: 'running' },
        {
          status: 'awaiting-confirmation',
          runId,
          styleId: plan.styleId,
          layoutOption: plan.layout,
          stage: 'awaiting-confirmation',
          finishedAt: null,
        },
      ),
    )
  } catch (error) {
    await failItem(base, item, runId, plan, error)
  }
}

async function executeItem(
  base: BatchRunBase,
  item: BatchItemRecord,
  batch: CreationBatchRecord,
  retry: boolean,
): Promise<void> {
  if (await recoveredItem(base, item, batch)) return
  const release = await creationScheduler().acquireSlot()
  try {
    const { plan } = planOrNull(item)
    const runId = await startItem(base, item, plan, retry)
    if (runId === null) return
    if (plan === null) {
      await failItem(
        base,
        item,
        runId,
        null,
        new BookError('BOOK_CREATION_STATE_INVALID', '批次条目缺少有效创作方案。'),
      )
    } else if (item.mode === 'free') {
      await runFree(base, item, runId, plan)
    } else {
      await runNonFree(base, item, batch, runId, plan)
    }
  } finally {
    release()
  }
}

export async function runBatchItems(
  base: BatchRunBase,
  snapshot?: CreationBatchRecord,
  targets?: readonly BatchItemRecord[],
  retry = false,
): Promise<void> {
  const batch = snapshot ?? (await findBatchOrThrow(base, base.batchId))
  const selected =
    targets ?? batch.items.filter((item) => item.status === 'pending' || item.status === 'running')
  if (!selected.length) return
  await withBatchLease(base, batch, retry, (owner) => runSelected(owner, batch, selected, retry))
}

async function runSelected(
  base: BatchRunBase,
  batch: CreationBatchRecord,
  selected: readonly BatchItemRecord[],
  retry: boolean,
) {
  // 领取租约前其他进程可能已移除目标，执行前再核对。
  const removed = await base.store.removedRunIds(bookScopeOf(base.scope), base.bookId, batch.id)
  if (selected.some((item) => item.runId && removed.has(item.runId)))
    throw new BookError('BOOK_CREATION_RUN_NOT_FOUND', '创作记录不存在。')
  // 自动模式沿用全局排队。手动模式只限制本批送入全局调度器的条目数。
  const limit =
    batch.summary.requestedConcurrency === undefined
      ? undefined
      : effectiveConcurrency(batch.summary, creationScheduler().maxParallel)
  const active = new Set<Promise<void>>()
  async function execute(item: BatchItemRecord) {
    if (limit === undefined) return executeItem(base, item, batch, retry)
    while (active.size >= limit) await Promise.race(active)
    const task = executeItem(base, item, batch, retry).catch(() => undefined)
    active.add(task)
    try {
      await task
    } finally {
      active.delete(task)
    }
  }
  const lanes = new Map<string, Promise<void>>()
  const tasks: Promise<void>[] = []
  for (const item of selected) {
    const previous = lanes.get(item.draftId) ?? Promise.resolve()
    const task = previous
      .catch(() => undefined)
      .then(() => execute(item))
      .catch(() => undefined)
    lanes.set(item.draftId, task)
    tasks.push(task)
  }
  await Promise.all(tasks)
  await mutateBatch(base, base.batchId, (items) => [...items], { cas: await casStats() })
}
