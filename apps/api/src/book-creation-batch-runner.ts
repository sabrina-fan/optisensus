import { randomHexId } from './books/studio.js'
import type { BatchItemRecord, CreationBatchRecord } from './books/creation-batch-types.js'
import type { CreationPlan, CreationRunRecord } from './books/creation-types.js'
import { normalizeCreationRequest } from './books/creation-request.js'
import { BookError } from './books/errors.js'
import { casStats } from './book-creation-cas.js'
import { executeNonFreeCreation } from './book-creation-execute.js'
import { planFromRecord } from './book-creation-support.js'
import { prepareFreeRun } from './book-creation-planner.js'
import { creationScheduler } from './book-creation-scheduler.js'
import { enrollBatchItem } from './book-creation-batch-enroll.js'
import { findBatchOrThrow, mutateBatch, replaceItem, type BatchContext } from './book-creation-batch-sync.js'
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

async function failedRunOf(
  base: BatchRunBase,
  runId: string,
  run: CreationRunRecord | null,
): Promise<CreationRunRecord | null> {
  if (run !== null) return run
  return base.store.findRun(bookScopeOf(base.scope), base.bookId, runId)
}

async function recoveredItem(
  base: BatchRunBase,
  item: BatchItemRecord,
  batch: CreationBatchRecord,
): Promise<boolean> {
  if (item.runId === null) return false
  const run = await base.store.findRun(bookScopeOf(base.scope), base.bookId, item.runId)
  if (run === null) return false
  if (run.status === 'completed') {
    const loaded = await base.runtime.loaded(base.store, base.scope, base.bookId)
    const enroll =
      item.enroll ??
      (await enrollBatchItem({
        runtime: base.runtime,
        scope: base.scope,
        loaded,
        draftId: item.draftId,
        exportId: run.draftExportId ?? '',
        enrollEnabled: batch.enroll,
      }))
    await mutateBatch(base, base.batchId, (items) =>
      replaceItem(items, item.index, {
        status: 'completed',
        runId: run.id,
        exportId: run.draftExportId,
        styleId: run.styleId ?? item.styleId,
        layoutOption: run.layoutOption ?? item.layoutOption,
        stage: 'completed',
        finishedAt: item.finishedAt ?? new Date().toISOString(),
        enroll,
      }),
    )
    return true
  }
  if (run.status === 'awaiting-confirmation' && item.mode === 'free') {
    await mutateBatch(base, base.batchId, (items) =>
      replaceItem(items, item.index, {
        status: 'awaiting-confirmation',
        runId: run.id,
        styleId: run.styleId ?? item.styleId,
        layoutOption: run.layoutOption ?? item.layoutOption,
        stage: 'awaiting-confirmation',
        finishedAt: null,
      }),
    )
    return true
  }
  return false
}

async function startItem(
  base: BatchRunBase,
  item: BatchItemRecord,
  plan: CreationPlan | null,
): Promise<string> {
  const runId = `bcr_${randomHexId()}`
  const now = new Date().toISOString()
  await mutateBatch(base, base.batchId, (items) =>
    replaceItem(items, item.index, {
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
  )
  return runId
}

type FinishItemInput = {
  base: BatchRunBase
  item: BatchItemRecord
  runId: string
  exportId: string
  plan: CreationPlan
  enroll: BatchItemRecord['enroll']
}

async function finishItem(input: FinishItemInput): Promise<void> {
  const { base, item, runId, exportId, plan, enroll } = input
  await mutateBatch(base, base.batchId, (items) =>
    replaceItem(items, item.index, {
      status: 'completed',
      runId,
      exportId,
      styleId: plan.styleId,
      layoutOption: plan.layout,
      stage: 'completed',
      finishedAt: new Date().toISOString(),
      enroll,
    }),
  )
}

async function failItem(
  base: BatchRunBase,
  item: BatchItemRecord,
  runId: string,
  plan: CreationPlan | null,
  error: unknown,
): Promise<void> {
  let run: CreationRunRecord | null = null
  try {
    run = await base.store.findRun(bookScopeOf(base.scope), base.bookId, runId)
  } catch {
    run = null
  }
  const evidence = failureEvidence(error, await failedRunOf(base, runId, run))
  await mutateBatch(base, base.batchId, (items) =>
    replaceItem(items, item.index, {
      status: 'failed',
      runId,
      errorCode: evidence.errorCode,
      errorMessage: evidence.errorMessage,
      stage: evidence.stage,
      finishedAt: new Date().toISOString(),
      styleId: plan?.styleId ?? item.styleId,
      layoutOption: plan?.layout ?? item.layoutOption,
    }),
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
    const executed = await executeNonFreeCreation({ ...base, loaded }, item.draftId, request, 'batch', {
      plan,
      runId,
    })
    const enroll = await enrollBatchItem({
      runtime: base.runtime,
      scope: base.scope,
      loaded: executed.loaded,
      draftId: item.draftId,
      exportId: executed.run.draftExportId ?? '',
      enrollEnabled: batch.enroll,
    })
    await finishItem({
      base,
      item,
      runId,
      exportId: executed.run.draftExportId ?? '',
      plan,
      enroll,
    })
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
      replaceItem(items, item.index, {
        status: 'awaiting-confirmation',
        runId,
        styleId: plan.styleId,
        layoutOption: plan.layout,
        stage: 'awaiting-confirmation',
        finishedAt: null,
      }),
    )
  } catch (error) {
    await failItem(base, item, runId, plan, error)
  }
}

async function runWithSlot(
  base: BatchRunBase,
  item: BatchItemRecord,
  batch: CreationBatchRecord,
): Promise<void> {
  const release = await creationScheduler().acquireSlot()
  try {
    const parsed = planOrNull(item)
    const runId = await startItem(base, item, parsed.plan)
    if (parsed.plan === null) {
      await failItem(
        base,
        item,
        runId,
        null,
        new BookError('BOOK_CREATION_STATE_INVALID', '批次条目缺少有效创作方案。'),
      )
      return
    }
    await runNonFree(base, item, batch, runId, parsed.plan)
  } catch {
    // 单条异常不阻断其他条目。
  } finally {
    release()
  }
}

async function runFreeItem(base: BatchRunBase, item: BatchItemRecord): Promise<void> {
  try {
    const parsed = planOrNull(item)
    const runId = await startItem(base, item, parsed.plan)
    if (parsed.plan === null) {
      await failItem(
        base,
        item,
        runId,
        null,
        new BookError('BOOK_CREATION_STATE_INVALID', '批次条目缺少有效创作方案。'),
      )
      return
    }
    await runFree(base, item, runId, parsed.plan)
  } catch {
    // 单条异常不阻断其他条目。
  }
}

async function executeItem(
  base: BatchRunBase,
  item: BatchItemRecord,
  batch: CreationBatchRecord,
): Promise<void> {
  if (await recoveredItem(base, item, batch)) return
  if (item.mode === 'free') await runFreeItem(base, item)
  else await runWithSlot(base, item, batch)
}

function selectedItems(
  batch: CreationBatchRecord,
  targets: readonly number[] | undefined,
): BatchItemRecord[] {
  return batch.items.filter((item) => {
    if (item.status !== 'pending' && item.status !== 'running') return false
    return targets === undefined || targets.includes(item.index)
  })
}

export async function runBatchItems(base: BatchRunBase, targets?: readonly number[]): Promise<void> {
  const batch = await findBatchOrThrow(base, base.batchId)
  const selected = selectedItems(batch, targets)
  const lanes = new Map<string, Promise<void>>()
  const tasks: Promise<void>[] = []
  for (const item of selected) {
    const previous = lanes.get(item.draftId) ?? Promise.resolve()
    const task = previous
      .catch(() => undefined)
      .then(() => executeItem(base, item, batch))
      .catch(() => undefined)
    lanes.set(item.draftId, task)
    tasks.push(task)
  }
  await Promise.all(tasks)
  await mutateBatch(base, base.batchId, (items) => [...items], { cas: await casStats() })
}
