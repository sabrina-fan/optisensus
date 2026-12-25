import { AccessError } from '../access-policy.ts'
import type { ModelInvocationView } from '../mp-005-views.ts'
import { applyInvocationResult } from './generation-apply.ts'
import type { GenerationRefreshBodyInput, GenerationStopBodyInput } from './generation-policy.ts'
import { activeGenerationRecord, isGenerationActive, replaceGenerationRecord } from './generation-types.ts'
import type { JmGenerationRecord, JmGenerationState } from './generation-types.ts'
import { attemptView, generationView, recordOfAttempt, responseFor, stateOf } from './generation-view.ts'
import type { JmGenerationAttemptView, JmGenerationView } from './generation-view.ts'
import { JmError } from './errors.ts'
import { callerOf, requireTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import type { JmTaskRecord } from './types.ts'

export type { JmGenerationAttemptView, JmGenerationView } from './generation-view.ts'
export type { GenerationSubmitResult } from './generation-view.ts'
export { submitGeneration } from './generation-submit.ts'

export type GenerationRefreshResult = {
  generation: JmGenerationView
  attempt: JmGenerationAttemptView
}

export type GenerationStopResult = {
  generation: JmGenerationView
  attempt: JmGenerationAttemptView | null
}

export async function readGeneration(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<{ generation: JmGenerationView }> {
  const task = await requireTask(deps.store, taskId, context.scope)
  return { generation: generationView(task, stateOf(task)) }
}

function refreshRecordOf(state: JmGenerationState, input: GenerationRefreshBodyInput): JmGenerationRecord {
  if (input.attemptId !== undefined) {
    const record = recordOfAttempt(state, input.attemptId)
    if (!record) throw new JmError('JM_GENERATION_NOT_FOUND', '未找到对应的生成记录')
    return record
  }
  const active = activeGenerationRecord(state)
  if (!active) throw new JmError('JM_GENERATION_NOT_FOUND', '当前没有进行中的生成记录')
  return active
}

async function lookupForRefresh(
  deps: JmOperationDeps,
  context: JmProjectContext,
  record: JmGenerationRecord,
): Promise<ModelInvocationView | null> {
  const caller = callerOf(context)
  try {
    return record.invocationId === null
      ? await deps.models.lookupInvocation(caller, record.modelIdempotencyKey, deps.traceId)
      : await deps.models.getInvocation(caller, record.invocationId, deps.traceId)
  } catch (error) {
    if (error instanceof AccessError) return null
    throw error
  }
}

export async function refreshGeneration(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: GenerationRefreshBodyInput,
): Promise<GenerationRefreshResult> {
  const task = await requireTask(deps.store, taskId, context.scope)
  if (input.expectedVersion !== undefined && task.version !== input.expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
  const state = stateOf(task)
  const record = refreshRecordOf(state, input)
  if (!isGenerationActive(record.status)) {
    return { generation: generationView(task, state), attempt: attemptView(record) }
  }
  const invocation = await lookupForRefresh(deps, context, record)
  if (!invocation) {
    const fresh = await requireTask(deps.store, taskId, context.scope)
    const freshState = stateOf(fresh)
    const freshRecord = recordOfAttempt(freshState, record.attemptId) ?? record
    return { generation: generationView(fresh, freshState), attempt: attemptView(freshRecord) }
  }
  await applyInvocationResult({
    deps,
    context,
    taskId,
    attemptId: record.attemptId,
    invocation,
  })
  const response = await responseFor(deps, context, taskId, record.attemptId)
  return { generation: response.generation, attempt: response.attempt }
}

type StopPlan = {
  activeIds: string[]
  pendingCancel: JmGenerationRecord[]
  stoppedAt: string
  stopReason: string
  changed: boolean
}

function planStop(state: JmGenerationState, input: GenerationStopBodyInput, nowIso: string): StopPlan {
  const active = state.records.filter((record) => isGenerationActive(record.status))
  const pendingCancel = active.filter((record) => !record.stopRequested)
  const stoppedAt = state.stoppedAt ?? nowIso
  const stopReason = state.stopReason ?? input.reason ?? '用户停止'
  const changed = state.stoppedAt !== stoppedAt || state.stopReason !== stopReason || pendingCancel.length > 0
  return {
    activeIds: active.map((record) => record.attemptId),
    pendingCancel,
    stoppedAt,
    stopReason,
    changed,
  }
}

function stopRequestedState(state: JmGenerationState, plan: StopPlan, nowIso: string): JmGenerationState {
  let next: JmGenerationState = {
    ...state,
    stoppedAt: plan.stoppedAt,
    stopReason: plan.stopReason,
  }
  for (const record of plan.pendingCancel) {
    next = replaceGenerationRecord(next, { ...record, stopRequested: true, updatedAt: nowIso })
  }
  return next
}

type StopSaved = {
  task: JmTaskRecord
  state: JmGenerationState
  activeIds: string[]
  pendingCancel: JmGenerationRecord[]
}

async function stopTaskInLock(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: GenerationStopBodyInput,
): Promise<StopSaved> {
  return deps.store.withTaskGenerationLock(taskId, context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
    if (input.expectedVersion !== undefined && task.version !== input.expectedVersion) {
      throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
    }
    const state = stateOf(task)
    const now = deps.now()
    const plan = planStop(state, input, now.toISOString())
    if (!plan.changed) {
      return { task, state, activeIds: plan.activeIds, pendingCancel: [] }
    }
    const saved = await tx.saveGenerationState(stopRequestedState(state, plan, now.toISOString()), now)
    return {
      task: saved,
      state: stateOf(saved),
      activeIds: plan.activeIds,
      pendingCancel: plan.pendingCancel,
    }
  })
}

async function cancelStoppedInvocation(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  record: JmGenerationRecord,
): Promise<void> {
  if (record.invocationId === null) return
  if (record.status !== 'pending' && record.status !== 'running') return
  try {
    const invocation = await deps.models.cancelInvocation(
      callerOf(context),
      record.invocationId,
      deps.traceId,
    )
    await applyInvocationResult({
      deps,
      context,
      taskId,
      attemptId: record.attemptId,
      invocation,
    })
  } catch (error) {
    if (!(error instanceof AccessError)) throw error
  }
}

export async function stopGeneration(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: GenerationStopBodyInput,
): Promise<GenerationStopResult> {
  const initialTask = await requireTask(deps.store, taskId, context.scope)
  if (input.expectedVersion !== undefined && initialTask.version !== input.expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
  const stopped = await stopTaskInLock(deps, context, taskId, input)
  for (const record of stopped.pendingCancel) {
    await cancelStoppedInvocation(deps, context, taskId, record)
  }
  const fresh = await requireTask(deps.store, taskId, context.scope)
  const freshState = stateOf(fresh)
  const attemptId = stopped.activeIds.at(-1) ?? null
  const attemptRecord = attemptId === null ? null : recordOfAttempt(freshState, attemptId)
  return {
    generation: generationView(fresh, freshState),
    attempt: attemptRecord === null ? null : attemptView(attemptRecord),
  }
}
