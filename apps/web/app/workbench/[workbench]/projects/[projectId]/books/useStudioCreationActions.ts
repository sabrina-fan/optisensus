'use client'

import {
  batchStudioCreation,
  confirmStudioCreation,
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

type CreationActionContext = {
  base: string
  book: StudioBookDetail
  canWrite: boolean
  selection: CreationSelectionController
  catalog: CreationCatalog | null
  catalogState: CreationCatalogController
  feedback: CreationFeedbackController
  batch: CreationBatchController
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
    const result = await batchStudioCreation(ctx.base, ctx.book.id, { batchId, items })
    ctx.onApplyBook(result.book)
    ctx.batch.clear()
    ctx.selection.setPlan(null)
    const pending = result.creations.filter((entry) => entry.status === 'awaiting-confirmation')
    ctx.feedback.setNotice(
      pending.length > 0
        ? `批量创作已提交 ${result.creations.length} 条，其中 ${pending.length} 条自由创作待确认模型与计费。`
        : `批量创作已提交 ${result.creations.length} 条并完成出片。`,
    )
    ctx.catalogState.refresh()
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
    ctx.catalogState.refresh()
  } catch (caught) {
    ctx.feedback.setError(errorText(caught))
    ctx.catalogState.refresh()
  } finally {
    ctx.feedback.setBusy(null)
  }
}

export function useCreationActions(input: CreationActionsInput) {
  const ctx: CreationActionContext = {
    ...input,
    catalog: input.catalogState.catalog,
  }
  return {
    runPlan: () => void runPlanAction(ctx),
    submitSingle: () => void submitSingleAction(ctx),
    addToBatch: () => addBatchAction(ctx),
    submitBatch: () => void submitBatchAction(ctx),
    confirmRun: (run: CreationRun) => void confirmRunAction(ctx, run),
  }
}

export type CreationActionsController = ReturnType<typeof useCreationActions>
