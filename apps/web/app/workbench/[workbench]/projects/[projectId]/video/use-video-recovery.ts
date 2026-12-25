'use client'

import {
  preflightVideoGeneration,
  submitVideoGeneration,
  videoFailureInfoOf,
} from '../../../../../../lib/video-generation-client.ts'
import { applyVideoSubmitFailure, retryVideoTask } from '../../../../../../lib/video-generation-tasks.ts'
import type { VideoTaskRecord } from '../../../../../../lib/video-generation-types.ts'
import { applySubmissionOutcome, nowIso } from './video-workspace-outcomes.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import type { VideoCatalog } from './use-video-catalog.ts'
import type { VideoSession } from './use-video-session.ts'
import type { VideoTaskStore } from './use-video-task-store.ts'

export type VideoRecoverAction = {
  recoverTask: (task: VideoTaskRecord) => Promise<void>
  publicState: Pick<VideoWorkspaceController, 'recoverTask'>
}

export function useVideoRecover(
  session: VideoSession,
  catalog: VideoCatalog,
  store: VideoTaskStore,
): VideoRecoverAction {
  const { workspaceId, projectId, canWrite, busyKey, setBusyKey, setNotice, inFlightRef } = session
  const { reloadAssets } = catalog
  const { replaceTask } = store
  const recoverTask = async (task: VideoTaskRecord): Promise<void> => {
    if (!canWrite || busyKey !== null || inFlightRef.current.has(task.id)) return
    inFlightRef.current.add(task.id)
    setBusyKey(`task:${task.id}:recover`)
    setNotice(null)
    replaceTask(task.id, (current) => ({
      ...current,
      status: 'submitting',
      error: null,
      updatedAt: nowIso(),
    }))
    try {
      const result = await submitVideoGeneration(workspaceId, projectId, task.request)
      applySubmissionOutcome({ replaceTask, setNotice, reloadAssets }, task.id, result)
    } catch (caught) {
      const failure = videoFailureInfoOf(caught)
      replaceTask(task.id, (current) => applyVideoSubmitFailure(current, failure, nowIso()))
      setNotice({
        tone: 'error',
        text: `恢复提交未完成：${failure.message}。仍保留同一幂等键，可再次恢复，不会重复扣费。`,
      })
    } finally {
      inFlightRef.current.delete(task.id)
      setBusyKey(null)
    }
  }
  return { recoverTask, publicState: { recoverTask } }
}

export type VideoRetryAction = {
  retryTask: (task: VideoTaskRecord) => Promise<void>
  publicState: Pick<VideoWorkspaceController, 'retryTask'>
}

export function useVideoRetry(
  session: VideoSession,
  catalog: VideoCatalog,
  store: VideoTaskStore,
): VideoRetryAction {
  const { workspaceId, projectId, canWrite, busyKey, setBusyKey, setNotice, inFlightRef } = session
  const { reloadAssets } = catalog
  const { replaceTask, persistTasks, tasksRef } = store
  const retryTask = async (task: VideoTaskRecord): Promise<void> => {
    if (!canWrite || busyKey !== null || inFlightRef.current.has(task.id)) return
    inFlightRef.current.add(task.id)
    setBusyKey(`task:${task.id}:retry`)
    setNotice(null)
    const retried = retryVideoTask(task, nowIso())
    try {
      await preflightVideoGeneration(workspaceId, projectId, retried.request)
      persistTasks([retried, ...tasksRef.current])
      const result = await submitVideoGeneration(workspaceId, projectId, retried.request)
      applySubmissionOutcome({ replaceTask, setNotice, reloadAssets }, retried.id, result)
    } catch (caught) {
      const failure = videoFailureInfoOf(caught)
      const exists = tasksRef.current.some((entry) => entry.id === retried.id)
      if (exists) {
        replaceTask(retried.id, (current) => applyVideoSubmitFailure(current, failure, nowIso()))
      } else {
        setNotice({ tone: 'error', text: `重新生成前预检失败：${failure.message}` })
      }
    } finally {
      inFlightRef.current.delete(task.id)
      setBusyKey(null)
    }
  }
  return { retryTask, publicState: { retryTask } }
}
