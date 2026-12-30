'use client'

import { useEffect, useRef } from 'react'
import {
  batchStudioCreation,
  retryStudioCreationBatch,
} from '../../../../../../lib/book-studio-creation-batch-client.ts'
import {
  confirmStudioCreation,
  removeStudioRun,
  createStudioCreation,
  planStudioCreation,
  type CreationCatalog,
  type CreationRun,
} from '../../../../../../lib/book-studio-creation-client.ts'
import type { StudioBookDetail } from '../../../../../../lib/book-studio-client.ts'
import { errorText } from './book-studio-format.ts'
import { confirmationBodyOf, modeLabelOf, type CreationFormValues } from './studio-creation-model.ts'
import type {
  CreationBatchController,
  CreationBatchEntry,
  CreationCatalogController,
  CreationFeedbackController,
  CreationSelectionController,
} from './useStudioCreation.ts'
import type { CreationBatchStateController } from './useStudioCreationBatchState.ts'

type CreationActionContext = {
  base: string
  book: StudioBookDetail
  canWrite: boolean
  selection: CreationSelectionController
  catalog: CreationCatalog | null
  catalogState: CreationCatalogController
  feedback: CreationFeedbackController
  batch: CreationBatchController
  batchState: CreationBatchStateController
  onApplyBook: (detail: StudioBookDetail) => void
}

type CreationActionsInput = Omit<CreationActionContext, 'catalog'>

type CurrentCheck = () => boolean

type ReadyRequest = { draftId: string; request: Record<string, unknown> }
type RetryBatchResult = Awaited<ReturnType<typeof retryStudioCreationBatch>>

function readyRequestOf(ctx: CreationActionContext): ReadyRequest | null {
  const { selection, feedback } = ctx
  feedback.setError(null)
  feedback.setNotice(null)
  if (!ctx.canWrite) return null
  if (selection.draftId === null) {
    feedback.setError('请先选择制作草稿。')
    return null
  }
  if (!selection.requestBuild.ok) {
    feedback.setError(selection.requestBuild.message)
    return null
  }
  return { draftId: selection.draftId, request: selection.requestBuild.request }
}

function batchEntryLabel(catalog: CreationCatalog | null, values: CreationFormValues, title: string): string {
  const mode = modeLabelOf(catalog, values.mode)
  let detail = ''
  if (values.mode === 'follow') {
    detail = '延续历史成片'
  } else if (values.mode === 'free') {
    detail = '自由创作（待确认）'
  }
  return detail.length === 0 ? `${mode} · ${title}` : `${mode}（${detail}）· ${title}`
}

function newBatchId(): string {
  return `web-${Date.now().toString(36)}-${Math.floor(Math.random() * 46656).toString(36)}`
}

async function runPlanAction(ctx: CreationActionContext, current: CurrentCheck): Promise<void> {
  const ready = readyRequestOf(ctx)
  if (ready === null) return
  ctx.feedback.setBusy('plan')
  try {
    const plan = await planStudioCreation(ctx.base, ctx.book.id, ready.draftId, ready.request)
    if (!current()) return
    ctx.selection.setPlan(plan)
    ctx.feedback.setNotice(`已生成创作计划：${plan.styleId} ${plan.styleName}（版式 ${plan.layoutName}）。`)
  } catch (caught) {
    if (current()) ctx.feedback.setError(errorText(caught))
  } finally {
    if (current()) ctx.feedback.setBusy(null)
  }
}

async function submitSingleAction(ctx: CreationActionContext, current: CurrentCheck): Promise<void> {
  const ready = readyRequestOf(ctx)
  if (ready === null) return
  ctx.feedback.setBusy('create')
  try {
    const result = await createStudioCreation(ctx.base, ctx.book.id, ready.draftId, ready.request)
    if (!current()) return
    ctx.selection.setPlan(null)
    ctx.onApplyBook(result.book)
    ctx.feedback.setNotice(
      result.creation.status === 'awaiting-confirmation'
        ? '自由创作已准备，请核对模型与计费条件后确认执行。'
        : '创作已完成并生成了可播放成片。',
    )
    ctx.catalogState.refresh()
  } catch (caught) {
    if (current()) ctx.feedback.setError(errorText(caught))
  } finally {
    if (current()) ctx.feedback.setBusy(null)
  }
}

function addBatchAction(ctx: CreationActionContext): void {
  const ready = readyRequestOf(ctx)
  if (ready === null) return
  if (ctx.batch.entries.length >= 30) {
    ctx.feedback.setError('批量创作队列最多 30 条。')
    return
  }
  const draft = ctx.book.drafts.find((entry) => entry.id === ready.draftId)
  const title = draft?.title ?? ready.draftId
  const entry: CreationBatchEntry = {
    revision: draft?.revision,
    key: `${Date.now().toString(36)}-${ctx.batch.entries.length}`,
    draftId: ready.draftId,
    request: ready.request,
    label: batchEntryLabel(ctx.catalog, ctx.selection.values, title),
  }
  ctx.batch.append(entry)
  ctx.feedback.setNotice(`已加入批量队列（${ctx.batch.entries.length}/30）。`)
}

function applyBatchResult(
  ctx: CreationActionContext,
  batch: Parameters<CreationBatchStateController['setBatch']>[0],
): void {
  ctx.batchState.setBatch(batch)
}

async function submitBatchAction(ctx: CreationActionContext, current: CurrentCheck): Promise<void> {
  ctx.feedback.setError(null)
  ctx.feedback.setNotice(null)
  if (!ctx.canWrite) return
  if (ctx.batch.entries.length === 0) {
    ctx.feedback.setError('请先把至少一条创作加入批量队列。')
    return
  }
  ctx.feedback.setBusy('batch')
  const batchId = newBatchId()
  try {
    const items = ctx.batch.entries.map((entry) => ({ draftId: entry.draftId, ...entry.request }))
    const result = await batchStudioCreation(ctx.base, ctx.book.id, {
      batchId,
      items,
      enroll: ctx.batch.enroll,
      ...(ctx.batch.concurrency !== undefined && { concurrency: ctx.batch.concurrency }),
    })
    if (!current()) return
    ctx.onApplyBook(result.book)
    ctx.batch.clear()
    ctx.selection.setPlan(null)
    applyBatchResult(ctx, result.batch)
    const { summary } = result.batch
    ctx.feedback.setNotice(
      summary.awaitingConfirmation > 0
        ? `批量创作 ${summary.completed}/${summary.total} 条完成，${summary.awaitingConfirmation} 条自由创作待确认模型与计费，已自动入工程 ${summary.enrolled} 条。`
        : `批量创作 ${summary.completed}/${summary.total} 条完成并出片，已自动入工程 ${summary.enrolled} 条。`,
    )
    ctx.catalogState.refresh()
    void ctx.batchState.refreshStatus()
  } catch (caught) {
    if (current()) {
      ctx.feedback.setError(errorText(caught))
      void ctx.batchState.refreshStatus()
    }
  } finally {
    if (current()) ctx.feedback.setBusy(null)
  }
}

async function confirmRunAction(
  ctx: CreationActionContext,
  run: CreationRun,
  current: CurrentCheck,
): Promise<void> {
  ctx.feedback.setError(null)
  ctx.feedback.setNotice(null)
  if (!ctx.canWrite) return
  const body = confirmationBodyOf(run.confirmation)
  if (body === null) {
    ctx.feedback.setError('该创作记录缺少待确认的模型与计费条件。')
    return
  }
  if (ctx.batch.checks[run.id] !== true) {
    ctx.feedback.setError('请先勾选确认已核对所用模型与计费条件。')
    return
  }
  ctx.feedback.setBusy(`confirm:${run.id}`)
  try {
    const result = await confirmStudioCreation(ctx.base, ctx.book.id, run.id, body)
    if (!current()) return
    ctx.batch.clearCheck(run.id)
    ctx.onApplyBook(result.book)
    ctx.feedback.setNotice('已确认自由创作的模型与计费条件，渲染完成并生成可播放成片。')
    if (run.batchId !== null) {
      await ctx.batchState.load(run.batchId).catch(() => undefined)
      if (!current()) return
      void ctx.batchState.refreshStatus()
    }
    ctx.catalogState.refresh()
  } catch (caught) {
    if (!current()) return
    ctx.feedback.setError(errorText(caught))
    ctx.catalogState.refresh()
  } finally {
    if (current()) ctx.feedback.setBusy(null)
  }
}

async function reloadBatch(ctx: CreationActionContext, current: CurrentCheck): Promise<void> {
  ctx.feedback.setError(null)
  const preferred = ctx.feedback.busy === 'batch' ? undefined : ctx.batchState.batch?.id
  const ok = await ctx.batchState.refresh(preferred)
  if (!current()) return
  await ctx.batchState.refreshStatus()
  if (!current()) return
  if (ok) ctx.feedback.setNotice(`已刷新批次。`)
}

function retryBodyOf(indexes: number[] | undefined): { items?: number[] } {
  return indexes === undefined || indexes.length === 0 ? {} : { items: indexes }
}

function retryNoticeOf(indexes: number[] | undefined, result: RetryBatchResult): string {
  const { summary } = result.batch
  const scope = indexes === undefined ? '失败条目' : `第 ${indexes.join('、')} 条`
  return `已补交${scope}：批次完成 ${summary.completed}/${summary.total} 条，失败 ${summary.failed} 条，已入工程 ${summary.enrolled} 条。`
}

function applyRetryResult(
  ctx: CreationActionContext,
  indexes: number[] | undefined,
  result: RetryBatchResult,
): void {
  ctx.onApplyBook(result.book)
  ctx.batchState.setBatch(result.batch)
  ctx.feedback.setNotice(retryNoticeOf(indexes, result))
  ctx.catalogState.refresh()
  void ctx.batchState.refreshStatus()
}

async function retryBatchAction(
  ctx: CreationActionContext,
  indexes: number[] | undefined,
  current: CurrentCheck,
): Promise<void> {
  ctx.feedback.setError(null)
  ctx.feedback.setNotice(null)
  if (!ctx.canWrite) return
  const batchId = ctx.batchState.batch?.id ?? null
  if (batchId === null) {
    ctx.feedback.setError('当前没有可补交的批次。')
    return
  }
  ctx.feedback.setBusy('retry')
  try {
    const result = await retryStudioCreationBatch(ctx.base, ctx.book.id, batchId, retryBodyOf(indexes))
    if (!current()) return
    applyRetryResult(ctx, indexes, result)
  } catch (caught) {
    if (!current()) return
    ctx.feedback.setError(errorText(caught))
    if (batchId.length > 0) await ctx.batchState.load(batchId).catch(() => undefined)
  } finally {
    if (current()) ctx.feedback.setBusy(null)
  }
}

async function removeRunAction(
  ctx: CreationActionContext,
  run: CreationRun,
  current: CurrentCheck,
): Promise<void> {
  ctx.feedback.setBusy('remove:' + run.id)
  ctx.feedback.setError(null)
  ctx.feedback.setNotice(null)
  try {
    await removeStudioRun(ctx.base, ctx.book.id, run)
    if (!current()) return
    ctx.batch.clearCheck(run.id)
    ctx.catalogState.forget(run.id)
    const batch = ctx.batchState.batch
    if (batch && run.batchId === batch.id) {
      ctx.batchState.setBatch({ ...batch, items: batch.items.filter((item) => item.runId !== run.id) })
    }
    ctx.feedback.setNotice('任务已移除，素材和已导出的成片已保留。')
  } finally {
    if (current()) ctx.feedback.setBusy(null)
  }
}

export function useCreationActions(input: CreationActionsInput) {
  const identity = `${input.base}\0${input.book.id}`
  const identityRef = useRef(identity)
  identityRef.current = identity
  const mounted = useRef(true)
  const sequence = useRef(0)
  const inFlight = useRef<{ identity: string; token: number } | null>(null)
  const resetBusy = input.feedback.setBusy
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      inFlight.current = null
    }
  }, [])
  useEffect(() => {
    inFlight.current = null
    resetBusy(null)
  }, [identity, resetBusy])
  const current = (): boolean => mounted.current && identityRef.current === identity
  const ctx: CreationActionContext = {
    ...input,
    catalog: input.catalogState.catalog,
  }
  async function runExclusive(action: (current: CurrentCheck) => Promise<void>): Promise<void> {
    if (!current() || inFlight.current?.identity === identity) return
    const token = (sequence.current += 1)
    inFlight.current = { identity, token }
    try {
      await action(current)
    } finally {
      if (inFlight.current?.token === token) inFlight.current = null
    }
  }
  return {
    runPlan: () => void runExclusive((isCurrent) => runPlanAction(ctx, isCurrent)),
    submitSingle: () => void runExclusive((isCurrent) => submitSingleAction(ctx, isCurrent)),
    addToBatch: () => {
      if (current() && inFlight.current?.identity !== identity) addBatchAction(ctx)
    },
    submitBatch: () => void runExclusive((isCurrent) => submitBatchAction(ctx, isCurrent)),
    removeRun: (run: CreationRun) => runExclusive((isCurrent) => removeRunAction(ctx, run, isCurrent)),
    confirmRun: (run: CreationRun) => void runExclusive((isCurrent) => confirmRunAction(ctx, run, isCurrent)),
    retryBatch: (indexes?: number[]) =>
      void runExclusive((isCurrent) => retryBatchAction(ctx, indexes, isCurrent)),
    refreshBatch: () => void reloadBatch(ctx, current),
  }
}

export type CreationActionsController = ReturnType<typeof useCreationActions>
