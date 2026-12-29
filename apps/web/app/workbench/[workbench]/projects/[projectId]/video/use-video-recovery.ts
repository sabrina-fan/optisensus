'use client'

import {
  preflightVideoGeneration,
  recoverVideoGeneration,
  submitVideoGeneration,
  videoFailureInfoOf,
  videoPath,
} from '../../../../../../lib/video-generation-client.ts'
import {
  applyVideoSubmitFailure,
  needsOriginalOrder,
  retryVideoTask,
  type VideoFailureInfo,
} from '../../../../../../lib/video-generation-tasks.ts'
import type { VideoSubmitResult, VideoTaskRecord } from '../../../../../../lib/video-generation-types.ts'
import { applySubmissionOutcome, nowIso } from './video-workspace-outcomes.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import type { VideoCatalog } from './use-video-catalog.ts'
import type { VideoSession } from './use-video-session.ts'
import type { VideoTaskStore } from './use-video-task-store.ts'
import {
  assertPreflightMatches,
  awaitWithSignal,
  quoteAndConfirmVideo,
  throwIfAborted,
} from './video-request-control.ts'

type RecoverOutcome =
  | { kind: 'idle' }
  | { kind: 'failed'; taskId: string; token: number; failure: VideoFailureInfo }
  | { kind: 'success'; taskId: string; token: number; result: VideoSubmitResult }

type RetryOutcome =
  | { kind: 'idle' }
  | { kind: 'failed'; taskId: string | null; token: number | null; failure: VideoFailureInfo }
  | { kind: 'success'; taskId: string; token: number; result: VideoSubmitResult }

type VideoRecoverAction = {
  recoverTask: (task: VideoTaskRecord) => Promise<void>
  publicState: Pick<VideoWorkspaceController, 'recoverTask'>
}

type RecoverContext = {
  session: VideoSession
  reloadAssets: VideoCatalog['reloadAssets']
  replaceTask: VideoTaskStore['replaceTask']
  tasksRef: VideoTaskStore['tasksRef']
  beginTaskRequest: VideoTaskStore['beginTaskRequest']
}

type RetryContext = RecoverContext & {
  addTask: VideoTaskStore['addTask']
  policies: VideoCatalog['policies']
}

async function resume(session: VideoSession, task: VideoTaskRecord, signal: AbortSignal) {
  const { workspaceId, projectId, workbench } = session
  const path = videoPath(workspaceId, projectId, workbench)
  const request = task.request
  const approval = session.approvalSignal(signal)
  try {
    return await awaitWithSignal(recoverVideoGeneration(path, request), signal)
  } catch (caught) {
    if (signal.aborted) throw caught
    if (!request.expectedModel || videoFailureInfoOf(caught).code !== 'VIDEO_ORDER_NOT_FOUND') throw caught
    // 本地没有受理意图时才允许用户再次核价确认。服务端还会按原键查中台。
    throwIfAborted(approval)
    const plan = await awaitWithSignal(
      preflightVideoGeneration(workspaceId, projectId, request, workbench),
      approval,
    )
    throwIfAborted(approval)
    assertPreflightMatches(plan, request, request.expectedModel.configVersion)
    const confirmation = await quoteAndConfirmVideo(path, request, approval)
    throwIfAborted(approval)
    return await awaitWithSignal(submitVideoGeneration(path, request, confirmation), signal)
  }
}

function recoveryAllowed(context: RecoverContext, task: VideoTaskRecord): boolean {
  return (
    context.session.canWriteCurrent() &&
    context.session.isCurrent(context.session.actionScope) &&
    !context.session.inFlightRef.current.has(task.id) &&
    context.tasksRef.current.some((entry) => entry.id === task.id)
  )
}

function beginRecovery(context: RecoverContext, task: VideoTaskRecord): number | null {
  if (!recoveryAllowed(context, task)) return null
  const token = context.beginTaskRequest(task.id)
  if (token < 0) return null
  context.session.inFlightRef.current.add(task.id)
  context.session.setNotice(null)
  const started = context.replaceTask(
    task.id,
    (current) => ({ ...current, status: 'submitting', error: null, updatedAt: nowIso() }),
    token,
  )
  if (!started) {
    context.session.inFlightRef.current.delete(task.id)
    return null
  }
  return token
}

async function executeRecovery(
  context: RecoverContext,
  task: VideoTaskRecord,
  signal: AbortSignal,
): Promise<RecoverOutcome> {
  const token = beginRecovery(context, task)
  if (token === null) return { kind: 'idle' }
  try {
    const result = await resume(context.session, task, signal)
    throwIfAborted(signal)
    if (!context.session.isCurrent(context.session.actionScope)) return { kind: 'idle' }
    return { kind: 'success', taskId: task.id, token, result }
  } catch (caught) {
    if (signal.aborted) throw caught
    return { kind: 'failed', taskId: task.id, token, failure: videoFailureInfoOf(caught) }
  } finally {
    context.session.inFlightRef.current.delete(task.id)
  }
}

function presentRecoveryOutcome(context: RecoverContext, outcome: RecoverOutcome, signal: AbortSignal): void {
  if (signal.aborted || outcome.kind === 'idle') return
  if (outcome.kind === 'success') {
    applySubmissionOutcome(
      {
        replaceTask: context.replaceTask,
        setNotice: context.session.setNotice,
        reloadAssets: context.reloadAssets,
      },
      outcome.taskId,
      outcome.result,
      outcome.token,
    )
    return
  }
  const applied = context.replaceTask(
    outcome.taskId,
    (current) =>
      applyVideoSubmitFailure(
        current,
        needsOriginalOrder(current) ? { ...outcome.failure, status: 0 } : outcome.failure,
        nowIso(),
      ),
    outcome.token,
  )
  if (applied) {
    context.session.setNotice({
      tone: 'error',
      text: `恢复提交未完成：${outcome.failure.message}。仍保留同一幂等键，可再次恢复，不会重复扣费。`,
    })
  }
}

export function useVideoRecover(
  session: VideoSession,
  catalog: VideoCatalog,
  store: VideoTaskStore,
): VideoRecoverAction {
  const context: RecoverContext = {
    session,
    reloadAssets: catalog.reloadAssets,
    replaceTask: store.replaceTask,
    tasksRef: store.tasksRef,
    beginTaskRequest: store.beginTaskRequest,
  }
  const recoverTask = async (task: VideoTaskRecord): Promise<void> => {
    await session.run({
      activity: `task:${task.id}:recover`,
      failureOf: videoFailureInfoOf,
      execute: (signal) => executeRecovery(context, task, signal),
      onSuccess: (outcome, signal) => presentRecoveryOutcome(context, outcome, signal),
    })
  }
  return { recoverTask, publicState: { recoverTask } }
}

function retryAllowed(context: RetryContext, task: VideoTaskRecord): boolean {
  return (
    context.session.canWriteCurrent() &&
    context.session.isCurrent(context.session.actionScope) &&
    !context.session.inFlightRef.current.has(task.id) &&
    !context.tasksRef.current.some(needsOriginalOrder)
  )
}

function prepareRetry(task: VideoTaskRecord, policies: VideoCatalog['policies']): VideoTaskRecord {
  const retried = retryVideoTask(task, nowIso())
  const profile = policies.find((policy) => policy.profile.profileKey === task.request.profileKey)?.profile
  if (!profile) throw new Error('原模型档案不可用')
  retried.provider = profile.provider
  retried.request.expectedModel = { modelId: profile.modelId, configVersion: profile.configVersion }
  return retried
}

async function confirmRetry(
  context: RetryContext,
  retried: VideoTaskRecord,
  signal: AbortSignal,
): Promise<string> {
  const path = videoPath(context.session.workspaceId, context.session.projectId, context.session.workbench)
  await awaitWithSignal(
    preflightVideoGeneration(
      context.session.workspaceId,
      context.session.projectId,
      retried.request,
      context.session.workbench,
    ),
    signal,
  )
  throwIfAborted(signal)
  return quoteAndConfirmVideo(path, retried.request, signal)
}

async function dispatchRetry(
  context: RetryContext,
  retried: VideoTaskRecord,
  confirmation: string,
  signal: AbortSignal,
): Promise<RetryOutcome> {
  const writeToken = context.addTask(retried)
  if (writeToken < 0) return { kind: 'idle' }
  try {
    const path = videoPath(context.session.workspaceId, context.session.projectId, context.session.workbench)
    const result = await awaitWithSignal(submitVideoGeneration(path, retried.request, confirmation), signal)
    throwIfAborted(signal)
    if (!context.session.isCurrent(context.session.actionScope)) return { kind: 'idle' }
    return { kind: 'success', taskId: retried.id, token: writeToken, result }
  } catch (caught) {
    if (signal.aborted) throw caught
    return { kind: 'failed', taskId: retried.id, token: writeToken, failure: videoFailureInfoOf(caught) }
  }
}

async function executeRetry(
  context: RetryContext,
  task: VideoTaskRecord,
  signal: AbortSignal,
): Promise<RetryOutcome> {
  if (!retryAllowed(context, task)) return { kind: 'idle' }
  context.session.inFlightRef.current.add(task.id)
  context.session.setNotice(null)
  const approval = context.session.approvalSignal(signal)
  try {
    const retried = prepareRetry(task, context.policies)
    const confirmation = await confirmRetry(context, retried, approval)
    throwIfAborted(approval)
    if (!context.session.isCurrent(context.session.actionScope)) return { kind: 'idle' }
    return await dispatchRetry(context, retried, confirmation, signal)
  } catch (caught) {
    if (approval.aborted) return { kind: 'idle' }
    return { kind: 'failed', taskId: null, token: null, failure: videoFailureInfoOf(caught) }
  } finally {
    context.session.inFlightRef.current.delete(task.id)
  }
}

function presentRetryOutcome(context: RetryContext, outcome: RetryOutcome, signal: AbortSignal): void {
  if (signal.aborted || outcome.kind === 'idle') return
  if (outcome.kind === 'failed') {
    if (outcome.taskId !== null && outcome.token !== null) {
      context.replaceTask(
        outcome.taskId,
        (current) => applyVideoSubmitFailure(current, outcome.failure, nowIso()),
        outcome.token,
      )
    } else {
      context.session.setNotice({ tone: 'error', text: `重新生成前预检失败：${outcome.failure.message}` })
    }
    return
  }
  applySubmissionOutcome(
    {
      replaceTask: context.replaceTask,
      setNotice: context.session.setNotice,
      reloadAssets: context.reloadAssets,
    },
    outcome.taskId,
    outcome.result,
    outcome.token,
  )
}

export function useVideoRetry(
  session: VideoSession,
  catalog: VideoCatalog,
  store: VideoTaskStore,
): {
  retryTask: (task: VideoTaskRecord) => Promise<void>
  publicState: Pick<VideoWorkspaceController, 'retryTask'>
} {
  const context: RetryContext = {
    session,
    reloadAssets: catalog.reloadAssets,
    replaceTask: store.replaceTask,
    tasksRef: store.tasksRef,
    beginTaskRequest: store.beginTaskRequest,
    addTask: store.addTask,
    policies: catalog.policies,
  }
  const retryTask = async (task: VideoTaskRecord): Promise<void> => {
    await session.run({
      activity: `task:${task.id}:retry`,
      failureOf: videoFailureInfoOf,
      execute: (signal) => executeRetry(context, task, signal),
      onSuccess: (outcome, signal) => presentRetryOutcome(context, outcome, signal),
    })
  }
  return { retryTask, publicState: { retryTask } }
}
