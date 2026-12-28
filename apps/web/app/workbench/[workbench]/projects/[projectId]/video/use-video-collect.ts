'use client'

import { useCallback, useEffect } from 'react'
import { collectVideoGeneration, videoFailureInfoOf } from '../../../../../../lib/video-generation-client.ts'
import {
  applyVideoCollectFailure,
  applyVideoCollectResult,
  pollingVideoTasks,
} from '../../../../../../lib/video-generation-tasks.ts'
import type { VideoTaskRecord } from '../../../../../../lib/video-generation-types.ts'
import { VIDEO_POLL_INTERVAL_MS, type VideoWorkspaceController } from './video-workspace-types.ts'
import { collectResultNotice, nowIso } from './video-workspace-outcomes.ts'
import type { VideoCatalog } from './use-video-catalog.ts'
import type { VideoSession } from './use-video-session.ts'
import type { VideoTaskStore } from './use-video-task-store.ts'

function skipCollect(
  task: VideoTaskRecord,
  manual: boolean,
  busyKey: string | null,
  inFlightRef: { current: Set<string> },
): boolean {
  if (task.invocation === null) return true
  if (inFlightRef.current.has(task.id)) return true
  return manual && busyKey !== null
}

export type VideoCollectAction = {
  collectTask: (task: VideoTaskRecord, manual?: boolean) => Promise<void>
  publicState: Pick<VideoWorkspaceController, 'collectTask'>
}

export function useVideoCollect(
  session: VideoSession,
  catalog: VideoCatalog,
  store: VideoTaskStore,
): VideoCollectAction {
  const { workspaceId, projectId, busyKey, setBusyKey, setNotice, inFlightRef } = session
  const { reloadAssets } = catalog
  const { replaceTask, tasks, tasksLoaded } = store
  const collectTask = useCallback(
    async (task: VideoTaskRecord, manual = true) => {
      if (skipCollect(task, manual, busyKey, inFlightRef)) return
      if (task.invocation === null) return
      inFlightRef.current.add(task.id)
      if (manual) setBusyKey(`task:${task.id}:collect`)
      const invocationId = task.invocation.invocationId
      try {
        const result = await collectVideoGeneration(workspaceId, projectId, invocationId, session.workbench)
        replaceTask(task.id, (current) => applyVideoCollectResult(current, result, nowIso()))
        const notice = collectResultNotice(result.invocation.status)
        if (notice !== null) setNotice(notice)
        if (result.invocation.status === 'succeeded') void reloadAssets()
      } catch (caught) {
        const failure = videoFailureInfoOf(caught)
        replaceTask(task.id, (current) => applyVideoCollectFailure(current, failure, nowIso()))
        if (manual) {
          setNotice({ tone: 'error', text: `查询进度失败：${failure.message}` })
        }
      } finally {
        inFlightRef.current.delete(task.id)
        if (manual) setBusyKey(null)
      }
    },
    [
      inFlightRef,
      session.workbench,
      busyKey,
      projectId,
      reloadAssets,
      replaceTask,
      setBusyKey,
      setNotice,
      workspaceId,
    ],
  )
  useEffect(() => {
    if (!tasksLoaded) return
    const pending = pollingVideoTasks(tasks)
    if (pending.length === 0) return
    const timer = window.setTimeout(() => {
      for (const task of pending) void collectTask(task, false)
    }, VIDEO_POLL_INTERVAL_MS)
    return () => window.clearTimeout(timer)
  }, [collectTask, tasks, tasksLoaded])
  return { collectTask, publicState: { collectTask } }
}
