import { useJmCny } from './JmMoney.tsx'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { runAuthoringTask, type AuthoringScope } from './authoring-scope.ts'
import { useLatestRequest } from './use-latest-request.ts'
import {
  errorMessageOf,
  fetchNarrationBudget,
  releaseNarrationSegmentBudget,
  reserveNarrationSegmentBudget,
  updateNarrationBudgetCap,
} from '../../../../../../lib/narration-client.ts'
import { budgetFields, parseBudgetFields, type BudgetFields } from '../../../../../../lib/narration-form.ts'
import type { JmTaskBudgetMutationResult } from '../../../../../../lib/narration-budget-types.ts'
import { roundSpending, type BudgetView } from '../../../../../../lib/narration-spending.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'

export type NarrationBudgetState = {
  budget: BudgetView | null
  budgetCapDraft: BudgetFields
  budgetLoading: boolean
  budgetConflict: (() => void) | null
  setBudgetCapDraft: (value: BudgetFields) => void
  refreshBudget: () => void
  saveBudgetCap: () => void
  reserveSegment: (segmentIndex: number, quoteSignature: string) => void
  releaseBudgetRequest: (requestId: string) => void
}

type BudgetHookOptions = {
  actor: string
  authoring: AuthoringScope
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  syncCleanTask: (task: JmTask) => void
  reopenTask: (taskId: string) => void
  hasDraft: () => boolean
  busy: boolean
  setBusy: (busy: boolean) => void
  setCurrentTask: (task: JmTask | null) => void
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  reloadModels?: () => Promise<unknown>
}

type MutationCtx = BudgetHookOptions & {
  budget: BudgetView | null
  acceptQuote: (result: JmTaskBudgetMutationResult) => void
  resetCap: () => void
}

async function runBudgetMutation(
  ctx: MutationCtx,
  key: string,
  action: () => Promise<JmTaskBudgetMutationResult>,
  messageOf: (result: JmTaskBudgetMutationResult) => string,
  syncCap = false,
): Promise<void> {
  await runAuthoringTask({
    scope: ctx.authoring,
    key: `budget:${key}`,
    exclusive: true,
    start: () => {
      ctx.setNotice(null)
      ctx.setBusy(true)
    },
    work: action,
    success: async (result, lease) => {
      ctx.acceptQuote(result)
      ctx.setCurrentTask(result.task)
      if (syncCap) ctx.resetCap()
      await ctx.reloadTasks().catch(() => undefined)
      if (!ctx.authoring.isActive(lease)) return
      await ctx.reloadModels?.().catch(() => undefined)
      if (!ctx.authoring.isActive(lease)) return
      ctx.setNotice({ tone: 'ok', text: messageOf(result) })
    },
    failure: (error) => ctx.setNotice({ tone: 'error', text: errorMessageOf(error) }),
    finish: () => ctx.setBusy(false),
  })
}

function refreshBudget(ctx: MutationCtx, loadBudget: (targetId: string) => Promise<void>): void {
  const { currentTask, reloadModels } = ctx
  if (!currentTask) return
  void loadBudget(currentTask.id)
  void reloadModels?.().catch(() => undefined)
}

function saveBudgetCap(ctx: MutationCtx, budgetCapDraft: BudgetFields): void {
  const { workspaceId, projectId, currentTask, canWrite } = ctx
  if (!canWrite || !currentTask || ctx.busy) return
  const parsed = parseBudgetFields(budgetCapDraft, currentTask.credit_budget)
  if (!parsed.ok) return ctx.setNotice({ tone: 'error', text: parsed.message })
  void runBudgetMutation(
    ctx,
    'cap',
    () =>
      updateNarrationBudgetCap(workspaceId, projectId, currentTask.id, {
        expectedVersion: currentTask.version,
        ...parsed.value,
      }),
    (r) => `任务预算已更新（v${r.task.version}）`,
    true,
  )
}

// 只沿本段同版本已明确释放的原单向前走。回执丢失、刷新和并发点击仍得到同一个键。
function reservationKey(task: JmTask, segmentIndex: number, budget: BudgetView) {
  const base = `web-${task.id}-s${segmentIndex}-v${task.version}`
  const released = new Set(
    budget.requests
      .filter(
        (r) => r.segment_index === segmentIndex && (r.status === 'cancelled' || r.status === 'released'),
      )
      .map((r) => r.idempotency_key),
  )
  let key = base
  for (let attempt = 2; released.has(key); attempt++) key = `${base}-r${attempt}`
  return key
}

function reserveSegmentBudget(ctx: MutationCtx, segmentIndex: number, quoteSignature: string): void {
  const { workspaceId, projectId, currentTask, canWrite } = ctx
  if (!canWrite || !currentTask || !ctx.budget || ctx.busy) return
  const key = reservationKey(currentTask, segmentIndex, ctx.budget)
  void runBudgetMutation(
    ctx,
    `reserve-${segmentIndex}`,
    () =>
      reserveNarrationSegmentBudget(workspaceId, projectId, currentTask.id, {
        segmentIndex,
        idempotencyKey: key,
        expectedQuoteSignature: quoteSignature,
      }),
    (r) =>
      r.replayed ? '已命中原预留请求，未重复占额' : `已预留第 ${segmentIndex} 段额度（v${r.task.version}）`,
  )
}

function releaseSegmentBudget(ctx: MutationCtx, requestId: string): void {
  const { workspaceId, projectId, currentTask, canWrite } = ctx
  if (!canWrite || !currentTask || ctx.busy) return
  void runBudgetMutation(
    ctx,
    `release-${requestId}`,
    () =>
      releaseNarrationSegmentBudget(workspaceId, projectId, currentTask.id, requestId, {
        reason: 'cancelled_before_submit',
        kind: 'cancelled',
      }),
    (r) => (r.replayed ? '预留已释放' : `已取消并释放预留（v${r.task.version}）`),
  )
}

type BudgetEditor = { options: BudgetHookOptions; capEdit: BudgetFields | null }

type ScopedQuote = JmTaskBudgetMutationResult & { workspaceId: string; actor: string }

function matchesEditor(quote: ScopedQuote, options: BudgetHookOptions) {
  return (
    quote.actor === options.actor &&
    quote.workspaceId === options.workspaceId &&
    quote.task.projectId === options.projectId &&
    quote.task.id === options.currentTask?.id
  )
}

function reconcileQuote(editor: BudgetEditor, quote: ScopedQuote) {
  const { options, capEdit } = editor
  const incoming = quote.task
  const current = options.currentTask
  if (!current || !matchesEditor(quote, options) || !options.authoring.isTask(incoming.id)) return false
  if (incoming.version < current.version) throw new Error('报价版本已过期，请重新刷新。')
  // 编辑可能发生在请求发出之后，采用新任务前按响应到达时的状态判断。
  if (incoming.version > current.version && !options.busy && capEdit === null && !options.hasDraft()) {
    options.syncCleanTask(incoming)
  }
  return true
}

function selectQuote(quote: ScopedQuote | null, options: BudgetHookOptions) {
  const { currentTask } = options
  if (!quote || !currentTask || !matchesEditor(quote, options)) return { snapshot: null, conflict: null }
  const sameVersion =
    quote.task.version === currentTask.version && quote.task.round_key === currentTask.round_key
  return {
    snapshot: sameVersion ? quote : null,
    conflict: quote.task.version > currentTask.version ? () => options.reopenTask(quote.task.id) : null,
  }
}

function useBudgetQuote(options: BudgetHookOptions, capEdit: BudgetFields | null) {
  const [quote, setQuote] = useState<ScopedQuote | null>(null)
  const [budgetLoading, setBudgetLoading] = useState(false)
  const { actor, workspaceId, projectId, currentTask, setNotice } = options
  const taskId = currentTask?.id ?? null
  const taskVersion = currentTask?.version ?? 0
  const round = currentTask?.round_key
  const requests = useLatestRequest()
  const latest = useRef({ options, capEdit })
  latest.current = { options, capEdit }

  const loadBudget = useCallback(
    async (targetId: string): Promise<void> => {
      const ticket = requests.begin()
      setBudgetLoading(true)
      setQuote(null)
      try {
        const result = await fetchNarrationBudget(workspaceId, projectId, targetId)
        if (!requests.isCurrent(ticket)) return
        if (result.task.id !== targetId || result.task.projectId !== projectId)
          throw new Error('报价与当前任务不一致，请重新打开任务。')
        const incoming = { ...result, workspaceId, actor }
        if (reconcileQuote(latest.current, incoming)) setQuote(incoming)
      } catch (error) {
        if (!requests.isCurrent(ticket)) return
        setNotice({ tone: 'error', text: errorMessageOf(error) })
      } finally {
        if (requests.isCurrent(ticket)) setBudgetLoading(false)
      }
    },
    [requests, actor, workspaceId, projectId, setNotice],
  )
  useEffect(() => {
    if (!taskId) {
      setBudgetLoading(false)
      setQuote(null)
      return
    }
    void loadBudget(taskId)
    return () => requests.invalidate()
  }, [taskId, taskVersion, round, loadBudget, requests])

  const { snapshot, conflict } = selectQuote(quote, options)
  const budget = useMemo(
    () =>
      snapshot && {
        ...snapshot.budget,
        spending: roundSpending(snapshot.task.spent, snapshot.budget),
      },
    [snapshot],
  )
  function acceptQuote(result: JmTaskBudgetMutationResult) {
    if (result.task.id !== taskId || result.task.projectId !== projectId)
      throw new Error('报价与当前任务不一致，请重新打开任务。')
    // 同版本写回不会触发按版本加载的 effect。
    if (result.task.version !== taskVersion || result.task.round_key !== round) return
    requests.invalidate()
    setBudgetLoading(false)
    setQuote({ ...result, workspaceId, actor })
  }
  return { budget, budgetLoading, loadBudget, conflict, acceptQuote }
}

export function useNarrationBudget(options: BudgetHookOptions): NarrationBudgetState {
  const [capEdit, setCapEdit] = useState<BudgetFields | null>(null)
  const { currentTask } = options
  const { budget, budgetLoading, loadBudget, conflict, acceptQuote } = useBudgetQuote(options, capEdit)
  useEffect(() => setCapEdit(null), [currentTask?.id])
  const fields = budgetFields(currentTask)
  const saved = { ...fields, budgetCny: useJmCny() ? (fields.budgetCny ?? '') : undefined }
  const budgetCapDraft = capEdit ?? saved
  const ctx: MutationCtx = {
    ...options,
    budget,
    acceptQuote,
    canWrite: options.canWrite && !!budget,
    resetCap: () => setCapEdit(null),
  }
  return {
    budget,
    budgetConflict: conflict,
    budgetCapDraft,
    budgetLoading,
    setBudgetCapDraft: (value) =>
      setCapEdit(
        value.budget === saved.budget &&
          value.budgetCny === saved.budgetCny &&
          value.creditBudget === saved.creditBudget
          ? null
          : value,
      ),
    refreshBudget: () => refreshBudget(ctx, loadBudget),
    saveBudgetCap: () => saveBudgetCap(ctx, budgetCapDraft),
    reserveSegment: (segmentIndex, quoteSignature) => reserveSegmentBudget(ctx, segmentIndex, quoteSignature),
    releaseBudgetRequest: (requestId) => releaseSegmentBudget(ctx, requestId),
  }
}
