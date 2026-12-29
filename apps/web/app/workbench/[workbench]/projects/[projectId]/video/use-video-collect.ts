'use client'

import { useCallback, useEffect } from 'react'
import { collectVideoGeneration, videoFailureInfoOf } from '../../../../../../lib/video-generation-client.ts'
import {
  applyVideoCollectFailure,
  applyVideoCollectResult,
  pollingVideoTasks,
} from '../../../../../../lib/video-generation-tasks.ts'
import type { VideoNotice, VideoTaskRecord } from '../../../../../../lib/video-generation-types.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import { collectResultNotice, nowIso } from './video-workspace-outcomes.ts'
import type { VideoCatalog } from './use-video-catalog.ts'
import type { VideoSession } from './use-video-session.ts'
import type { VideoTaskStore } from './use-video-task-store.ts'
import { awaitWithSignal, throwIfAborted } from './video-request-control.ts'

const VIDEO_POLL_INTERVAL_MS = 5000

type CollectContext = {
  workspaceId: string
  projectId: string
  workbench: 'ic' | 'cy'
  scopeKey: string
  isScopeCurrent: (scope: string) => boolean
  inFlightRef: { current: Set<string> }
  setNotice: (notice: VideoNotice | null) => void
  beginTaskRequest: (taskId: string) => number
  replaceTask: VideoTaskStore['replaceTask']
  reloadAssets: () => Promise<void>
}

type VideoCollectAction = {
  collectTask: (task: VideoTaskRecord, manual?: boolean) => Promise<void>
  publicState: Pick<VideoWorkspaceController, 'collectTask'>
}

type CollectLease = { token: number; invocationId: string }

function beginCollect(context: CollectContext, task: VideoTaskRecord): CollectLease | null {
  if (
    task.invocation === null ||
    context.inFlightRef.current.has(task.id) ||
    !context.isScopeCurrent(context.scopeKey)
  )
    return null
  const token = context.beginTaskRequest(task.id)
  if (token < 0) return null
  context.inFlightRef.current.add(task.id)
  return { token, invocationId: task.invocation.invocationId }
}

function applyCollectedResult(
  context: CollectContext,
  task: VideoTaskRecord,
  lease: CollectLease,
  result: Awaited<ReturnType<typeof collectVideoGeneration>>,
): void {
  if (!context.isScopeCurrent(context.scopeKey)) return
  const applied = context.replaceTask(
    task.id,
    (current) => applyVideoCollectResult(current, result, nowIso()),
    lease.token,
  )
  if (!applied) return
  const notice = collectResultNotice(result.invocation.status)
  if (notice !== null) context.setNotice(notice)
  if (result.invocation.status === 'succeeded') void context.reloadAssets()
}

function applyCollectError(
  context: CollectContext,
  task: VideoTaskRecord,
  lease: CollectLease,
  failure: { caught: unknown; signal: AbortSignal; manual: boolean },
): void {
  if (failure.signal.aborted || !context.isScopeCurrent(context.scopeKey)) return
  const details = videoFailureInfoOf(failure.caught)
  const applied = context.replaceTask(
    task.id,
    (current) => applyVideoCollectFailure(current, details, nowIso()),
    lease.token,
  )
  if (failure.manual && applied) {
    context.setNotice({ tone: 'error', text: `查询进度失败：${details.message}` })
  }
}

async function collectTaskOnce(
  context: CollectContext,
  task: VideoTaskRecord,
  signal: AbortSignal,
  manual: boolean,
): Promise<void> {
  const lease = beginCollect(context, task)
  if (!lease) return
  try {
    const result = await awaitWithSignal(
      collectVideoGeneration(context.workspaceId, context.projectId, lease.invocationId, context.workbench),
      signal,
    )
    throwIfAborted(signal)
    applyCollectedResult(context, task, lease, result)
  } catch (caught) {
    applyCollectError(context, task, lease, { caught, signal, manual })
  } finally {
    context.inFlightRef.current.delete(task.id)
  }
}

function useManualCollect(
  session: VideoSession,
  catalog: VideoCatalog,
  store: VideoTaskStore,
): (task: VideoTaskRecord, manual?: boolean) => Promise<void> {
  const { workspaceId, projectId, workbench, scopeKey, setNotice, run, isScopeCurrent, inFlightRef } = session
  const { reloadAssets } = catalog
  const { beginTaskRequest, replaceTask } = store
  return useCallback(
    async (task: VideoTaskRecord) => {
      if (task.invocation === null || inFlightRef.current.has(task.id)) return
      const context: CollectContext = {
        workspaceId,
        projectId,
        workbench,
        scopeKey,
        isScopeCurrent,
        inFlightRef,
        setNotice,
        beginTaskRequest,
        replaceTask,
        reloadAssets,
      }
      await run({
        activity: `task:${task.id}:collect`,
        failureOf: videoFailureInfoOf,
        execute: (signal) => collectTaskOnce(context, task, signal, true),
      })
    },
    [
      beginTaskRequest,
      inFlightRef,
      isScopeCurrent,
      projectId,
      reloadAssets,
      replaceTask,
      run,
      scopeKey,
      setNotice,
      workbench,
      workspaceId,
    ],
  )
}

function useAutoCollect(session: VideoSession, catalog: VideoCatalog, store: VideoTaskStore): void {
  const { workspaceId, projectId, workbench, scopeKey, setNotice, isScopeCurrent, inFlightRef } = session
  const { reloadAssets } = catalog
  const { beginTaskRequest, replaceTask, tasks, tasksLoaded } = store
  useEffect(() => {
    if (session.suspended || !tasksLoaded) return
    const pending = pollingVideoTasks(tasks)
    if (pending.length === 0) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      const context: CollectContext = {
        workspaceId,
        projectId,
        workbench,
        scopeKey,
        isScopeCurrent,
        inFlightRef,
        setNotice,
        beginTaskRequest,
        replaceTask,
        reloadAssets,
      }
      for (const task of pending) void collectTaskOnce(context, task, controller.signal, false)
    }, VIDEO_POLL_INTERVAL_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [
    beginTaskRequest,
    inFlightRef,
    isScopeCurrent,
    projectId,
    reloadAssets,
    replaceTask,
    scopeKey,
    setNotice,
    tasks,
    tasksLoaded,
    session.suspended,
    workbench,
    workspaceId,
  ])
}

export function useVideoCollect(
  session: VideoSession,
  catalog: VideoCatalog,
  store: VideoTaskStore,
): VideoCollectAction {
  const collectTask = useManualCollect(session, catalog, store)
  useAutoCollect(session, catalog, store)
  return { collectTask, publicState: { collectTask } }
}
