import { useCallback, useEffect, useRef, useState } from 'react'
import {
  errorMessageOf,
  fetchNarrationBudget,
  releaseNarrationSegmentBudget,
  reserveNarrationSegmentBudget,
  updateNarrationBudgetCap,
} from '../../../../../../lib/narration-client.ts'
import type {
  JmTaskBudget,
  JmTaskBudgetMutationResult,
} from '../../../../../../lib/narration-budget-types.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'

export type NarrationBudgetState = {
  budget: JmTaskBudget | null
  budgetCapDraft: string
  budgetLoading: boolean
  setBudgetCapDraft: (value: string) => void
  refreshBudget: () => void
  saveBudgetCap: () => void
  reserveSegment: (segmentIndex: number, quoteSignature: string) => void
  releaseBudgetRequest: (requestId: string) => void
}

type BudgetHookOptions = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  setBusy: (busy: boolean) => void
  setCurrentTask: (task: JmTask | null) => void
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  reloadModels?: () => Promise<unknown>
}

type MutationCtx = BudgetHookOptions & {
  setBudget: (budget: JmTaskBudget | null) => void
  setBudgetCapDraft: (value: string) => void
}

async function runBudgetMutation(
  ctx: MutationCtx,
  action: () => Promise<JmTaskBudgetMutationResult>,
  messageOf: (result: JmTaskBudgetMutationResult) => string,
  syncCap = false,
): Promise<void> {
  ctx.setNotice(null)
  ctx.setBusy(true)
  try {
    const result = await action()
    ctx.setCurrentTask(result.task)
    ctx.setBudget(result.budget)
    if (syncCap) ctx.setBudgetCapDraft(String(result.budget.task_budget))
    await ctx.reloadTasks().catch(() => undefined)
    await ctx.reloadModels?.().catch(() => undefined)
    ctx.setNotice({ tone: 'ok', text: messageOf(result) })
  } catch (error) {
    ctx.setNotice({ tone: 'error', text: errorMessageOf(error) })
  } finally {
    ctx.setBusy(false)
  }
}

function budgetHandlers(
  ctx: MutationCtx,
  loadBudget: (targetId: string) => Promise<void>,
  budgetCapDraft: string,
) {
  const { workspaceId, projectId, currentTask, canWrite, reloadModels } = ctx
  return {
    refreshBudget: () => {
      if (!currentTask) return
      void loadBudget(currentTask.id)
      void reloadModels?.().catch(() => undefined)
    },
    saveBudgetCap: () => {
      if (!canWrite || !currentTask) return
      const parsed = Number(budgetCapDraft.trim())
      void runBudgetMutation(
        ctx,
        () =>
          updateNarrationBudgetCap(workspaceId, projectId, currentTask.id, {
            expectedVersion: currentTask.version,
            budget: parsed,
          }),
        (r) => `任务预算已更新（v${r.task.version}）`,
        true,
      )
    },
    reserveSegment: (segmentIndex: number, quoteSignature: string) => {
      if (!canWrite || !currentTask) return
      const key = `web-${currentTask.id}-s${segmentIndex}-v${currentTask.version}`
      void runBudgetMutation(
        ctx,
        () =>
          reserveNarrationSegmentBudget(workspaceId, projectId, currentTask.id, {
            segmentIndex,
            idempotencyKey: key,
            expectedQuoteSignature: quoteSignature,
          }),
        (r) =>
          r.replayed
            ? '已命中原预留请求，未重复占额'
            : `已预留第 ${segmentIndex} 段额度（v${r.task.version}）`,
      )
    },
    releaseBudgetRequest: (requestId: string) => {
      if (!canWrite || !currentTask) return
      void runBudgetMutation(
        ctx,
        () =>
          releaseNarrationSegmentBudget(workspaceId, projectId, currentTask.id, requestId, {
            reason: 'cancelled_before_submit',
            kind: 'cancelled',
          }),
        (r) => (r.replayed ? '预留已释放' : `已取消并释放预留（v${r.task.version}）`),
      )
    },
  }
}

export function useNarrationBudget(options: BudgetHookOptions): NarrationBudgetState {
  const [budget, setBudget] = useState<JmTaskBudget | null>(null)
  const [budgetCapDraft, setBudgetCapDraft] = useState('')
  const [budgetLoading, setBudgetLoading] = useState(false)
  const { workspaceId, projectId, currentTask, setNotice } = options
  const taskId = currentTask?.id ?? null
  const taskVersion = currentTask?.version ?? 0
  const sequence = useRef(0)
  const [pricedTask, setPricedTask] = useState<JmTask | null>(null)
  const ctx: MutationCtx = { ...options, setBudget, setBudgetCapDraft }

  const loadBudget = useCallback(
    async (targetId: string): Promise<void> => {
      const request = ++sequence.current
      setBudgetLoading(true)
      setPricedTask(null)
      try {
        const result = await fetchNarrationBudget(workspaceId, projectId, targetId)
        if (request !== sequence.current) return
        if (result.task.id !== targetId || result.task.projectId !== projectId)
          throw new Error('报价与当前任务不一致，请重新打开任务。')
        setPricedTask(result.task)
        setBudget(result.budget)
        setBudgetCapDraft(String(result.budget.task_budget))
      } catch (error) {
        if (request !== sequence.current) return
        setNotice({ tone: 'error', text: errorMessageOf(error) })
      } finally {
        if (request === sequence.current) setBudgetLoading(false)
      }
    },
    [workspaceId, projectId, setNotice],
  )

  const invalidate = useCallback(() => {
    sequence.current++
  }, [])
  useEffect(() => {
    if (!taskId) {
      setBudgetLoading(false)
      setBudget(null)
      setBudgetCapDraft('')
      return
    }
    void loadBudget(taskId)
    return invalidate
  }, [taskId, taskVersion, loadBudget, invalidate])

  return {
    budget: pricedTask?.id === taskId && pricedTask.version === taskVersion ? budget : null,
    budgetCapDraft,
    budgetLoading,
    setBudgetCapDraft,
    ...budgetHandlers(ctx, loadBudget, budgetCapDraft),
  }
}
