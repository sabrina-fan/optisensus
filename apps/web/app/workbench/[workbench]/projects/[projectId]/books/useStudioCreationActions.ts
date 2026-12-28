'use client'

import { useRef } from 'react'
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
import {
  confirmationBodyOf,
  modeLabelOf,
  styleLabelOf,
  type CreationFormValues,
} from './studio-creation-model.ts'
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

type ReadyRequest = { draftId: string; request: Record<string, unknown> }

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
  if (values.mode === 'pick') {
    detail = values.styleIds.map((id) => styleLabelOf(catalog, id)).join('、')
  } else if (values.mode === 'follow') {
    detail = '延续历史成片'
  } else if (values.mode === 'free') {
    detail = '自由创作（待确认）'
  }
  return detail.length === 0 ? `${mode} · ${title}` : `${mode}（${detail}）· ${title}`
}

function newBatchId(): string {
  return `web-${Date.now().toString(36)}-${Math.floor(Math.random() * 46656).toString(36)}`
}

async function runPlanAction(ctx: CreationActionContext): Promise<void> {
  const ready = readyRequestOf(ctx)
  if (ready === null) return
  ctx.feedback.setBusy('plan')
  try {
    const plan = await planStudioCreation(ctx.base, ctx.book.id, ready.draftId, ready.request)
    ctx.selection.setPlan(plan)
    ctx.feedback.setNotice(`已生成创作计划：${plan.styleId} ${plan.styleName}（版式 ${plan.layoutName}）。`)
  } catch (caught) {
    ctx.feedback.setError(errorText(caught))
  } finally {
    ctx.feedback.setBusy(null)
  }
}

async function submitSingleAction(ctx: CreationActionContext): Promise<void> {
  const ready = readyRequestOf(ctx)
  if (ready === null) return
  ctx.feedback.setBusy('create')
  try {
    const result = await createStudioCreation(ctx.base, ctx.book.id, ready.draftId, ready.request)
    ctx.selection.setPlan(null)
    ctx.onApplyBook(result.book)
    ctx.feedback.setNotice(
      result.creation.status === 'awaiting-confirmation'
        ? '自由创作已准备，请核对模型与计费条件后确认执行。'
        : '创作已完成并生成了可播放成片。',
    )
    ctx.catalogState.refresh()
  } catch (caught) {
    ctx.feedback.setError(errorText(caught))
  } finally {
    ctx.feedback.setBusy(null)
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

async function submitBatchAction(ctx: CreationActionContext): Promise<void> {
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
    })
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
    ctx.feedback.setError(errorText(caught))
  } finally {
    ctx.feedback.setBusy(null)
  }
}

async function confirmRunAction(ctx: CreationActionContext, run: CreationRun): Promise<void> {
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
    ctx.batch.clearCheck(run.id)
    ctx.onApplyBook(result.book)
    ctx.feedback.setNotice('已确认自由创作的模型与计费条件，渲染完成并生成可播放成片。')
    if (run.batchId !== null) {
      await ctx.batchState.load(run.batchId).catch(() => undefined)
      void ctx.batchState.refreshStatus()
    }
    ctx.catalogState.refresh()
  } catch (caught) {
    ctx.feedback.setError(errorText(caught))
    ctx.catalogState.refresh()
  } finally {
    ctx.feedback.setBusy(null)
  }
}

async function reloadBatch(ctx: CreationActionContext): Promise<void> {
  ctx.feedback.setError(null)
  const batchId = ctx.batchState.batch?.id ?? null
  if (batchId === null) {
    ctx.feedback.setNotice('当前还没有已提交的批次。')
    return
  }
  const ok = await ctx.batchState.load(batchId)
  await ctx.batchState.refreshStatus()
  if (ok) ctx.feedback.setNotice(`已刷新批次 ${batchId}。`)
}

async function retryBatchAction(ctx: CreationActionContext, indexes?: number[]): Promise<void> {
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
    const body = indexes === undefined || indexes.length === 0 ? {} : { items: indexes }
    const result = await retryStudioCreationBatch(ctx.base, ctx.book.id, batchId, body)
    ctx.onApplyBook(result.book)
    ctx.batchState.setBatch(result.batch)
    const { summary } = result.batch
    const scope = indexes === undefined ? '失败条目' : `第 ${indexes.join('、')} 条`
    ctx.feedback.setNotice(
      `已补交${scope}：批次完成 ${summary.completed}/${summary.total} 条，失败 ${summary.failed} 条，已入工程 ${summary.enrolled} 条。`,
    )
    ctx.catalogState.refresh()
    void ctx.batchState.refreshStatus()
  } catch (caught) {
    ctx.feedback.setError(errorText(caught))
    if (batchId.length > 0) await ctx.batchState.load(batchId).catch(() => undefined)
  } finally {
    ctx.feedback.setBusy(null)
  }
}

export function useCreationActions(input: CreationActionsInput) {
  const inFlight = useRef(false)
  const ctx: CreationActionContext = {
    ...input,
    catalog: input.catalogState.catalog,
  }
  async function runExclusive(action: () => Promise<void>): Promise<void> {
    if (inFlight.current) return
    inFlight.current = true
    try {
      await action()
    } finally {
      inFlight.current = false
    }
  }
  return {
    runPlan: () => void runExclusive(() => runPlanAction(ctx)),
    submitSingle: () => void runExclusive(() => submitSingleAction(ctx)),
    addToBatch: () => {
      if (!inFlight.current) addBatchAction(ctx)
    },
    submitBatch: () => void runExclusive(() => submitBatchAction(ctx)),
    removeRun: (run: CreationRun) =>
      runExclusive(async () => {
        ctx.feedback.setBusy('remove:' + run.id)
        ctx.feedback.setError(null)
        ctx.feedback.setNotice(null)
        try {
          await removeStudioRun(ctx.base, ctx.book.id, run)
          ctx.batch.clearCheck(run.id)
          ctx.catalogState.forget(run.id)
          const batch = ctx.batchState.batch
          if (batch && run.batchId === batch.id) {
            ctx.batchState.setBatch({ ...batch, items: batch.items.filter((item) => item.runId !== run.id) })
          }
          ctx.feedback.setNotice('任务已移除，素材和已导出的成片已保留。')
        } finally {
          ctx.feedback.setBusy(null)
        }
      }),
    confirmRun: (run: CreationRun) => void runExclusive(() => confirmRunAction(ctx, run)),
    retryBatch: (indexes?: number[]) => void runExclusive(() => retryBatchAction(ctx, indexes)),
    refreshBatch: () => void runExclusive(() => reloadBatch(ctx)),
  }
}

export type CreationActionsController = ReturnType<typeof useCreationActions>
