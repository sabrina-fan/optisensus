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

function reserveSegmentBudget(ctx: MutationCtx, segmentIndex: number, quoteSignature: string): void {
  const { workspaceId, projectId, currentTask, canWrite } = ctx
  if (!canWrite || !currentTask || ctx.busy) return
  const key = `web-${currentTask.id}-s${segmentIndex}-v${currentTask.version}`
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

function reconcileQuote(editor: BudgetEditor, incoming: JmTask) {
  const { options, capEdit } = editor
  const current = options.currentTask
  if (!current || current.id !== incoming.id || options.projectId !== incoming.projectId) return false
  if (incoming.version < current.version) throw new Error('报价版本已过期，请重新刷新。')
  // 编辑可能发生在请求发出之后，采用新任务前按响应到达时的状态判断。
  if (incoming.version > current.version && !options.busy && capEdit === null && !options.hasDraft()) {
    options.syncCleanTask(incoming)
  }
  return true
}

type ScopedQuote = JmTaskBudgetMutationResult & { workspaceId: string }

function selectQuote(quote: ScopedQuote | null, options: BudgetHookOptions) {
  const { workspaceId, projectId, currentTask } = options
  if (
    !quote ||
    !currentTask ||
    quote.workspaceId !== workspaceId ||
    quote.task.projectId !== projectId ||
    quote.task.id !== currentTask.id
  )
    return { snapshot: null, conflict: null }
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
  const { workspaceId, projectId, currentTask, setNotice } = options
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
        if (
          latest.current.options.workspaceId !== workspaceId ||
          !latest.current.options.authoring.isTask(targetId)
        )
          return
        if (!reconcileQuote(latest.current, result.task)) return
        setQuote({ ...result, workspaceId })
      } catch (error) {
        if (!requests.isCurrent(ticket)) return
        setNotice({ tone: 'error', text: errorMessageOf(error) })
      } finally {
        if (requests.isCurrent(ticket)) setBudgetLoading(false)
      }
    },
    [requests, workspaceId, projectId, setNotice],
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
  return { budget, budgetLoading, loadBudget, conflict }
}

export function useNarrationBudget(options: BudgetHookOptions): NarrationBudgetState {
  const [capEdit, setCapEdit] = useState<BudgetFields | null>(null)
  const { currentTask } = options
  const { budget, budgetLoading, loadBudget, conflict } = useBudgetQuote(options, capEdit)
  useEffect(() => setCapEdit(null), [currentTask?.id])
  const fields = budgetFields(currentTask)
  const saved = { ...fields, budgetCny: useJmCny() ? (fields.budgetCny ?? '') : undefined }
  const budgetCapDraft = capEdit ?? saved
  const ctx: MutationCtx = {
    ...options,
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
