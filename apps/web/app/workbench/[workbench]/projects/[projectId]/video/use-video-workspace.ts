'use client'

import { useCallback } from 'react'
import {
  applyVideoCollectResult,
  videoTasksStorageKey,
  videoAccountTasksKey,
} from '../../../../../../lib/video-generation-tasks.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import { collectResultNotice, nowIso, receiptWouldRegress } from './video-workspace-outcomes.ts'
import { useVideoCatalog } from './use-video-catalog.ts'
import { useVideoCollect } from './use-video-collect.ts'
import { useVideoForm } from './use-video-form.ts'
import { useVideoRecover, useVideoRetry } from './use-video-recovery.ts'
import { useVideoResults } from './use-video-results.ts'
import { useVideoSession } from './use-video-session.ts'
import { useVideoSubmit } from './use-video-submit.ts'
import { useVideoTaskStore } from './use-video-task-store.ts'

export type WorkspaceProps = {
  workspaceId: string
  projectId: string
  canWrite: boolean
  workbench: 'ic' | 'cy'
  storageScope: string
  legacyScope?: string | undefined
}

function taskKeys({ workspaceId, projectId, workbench, storageScope, legacyScope }: WorkspaceProps) {
  return {
    legacyKey: (workbench === 'cy' ? 'cy:' : '') + videoTasksStorageKey(workspaceId, projectId),
    accountKey: videoAccountTasksKey(storageScope, workspaceId, workbench, projectId),
    // 旧格式使用冒号拼接，含分隔符时无法确认项目归属。
    legacyScope: workspaceId.includes(':') || projectId.includes(':') ? undefined : legacyScope,
  }
}

export function useVideoWorkspace(props: WorkspaceProps): VideoWorkspaceController {
  const { workspaceId, projectId, canWrite, workbench } = props
  const session = useVideoSession(workspaceId, projectId, canWrite, workbench)
  const catalog = useVideoCatalog(workspaceId, projectId, workbench)
  const store = useVideoTaskStore(taskKeys(props), catalog.models)
  const form = useVideoForm(catalog, session)
  const submit = useVideoSubmit(session, catalog, form, store)
  const recover = useVideoRecover(session, catalog, store)
  const retry = useVideoRetry(session, catalog, store)
  const collect = useVideoCollect(session, catalog, store)
  const results = useVideoResults(session)
  const { isActive, canWriteCurrent } = session
  const { tasksRef, beginTaskRequest, replaceTask } = store
  const { reloadAssets } = catalog
  const { setNotice } = session
  const applyReceipt = useCallback(
    (key: string, result: Parameters<VideoWorkspaceController['applyReceipt']>[1]) => {
      if (!isActive() || !canWriteCurrent()) return
      const task = tasksRef.current.find((entry) => entry.idempotencyKey === key)
      if (task && receiptWouldRegress(task, result)) return
      if (task) {
        const token = beginTaskRequest(task.id)
        if (token < 0) return
        const applied = replaceTask(
          task.id,
          (current) => applyVideoCollectResult(current, result, nowIso()),
          token,
        )
        if (!applied) return
      }
      setNotice(collectResultNotice(result.invocation.status))
      if (result.registered.length) void reloadAssets()
    },
    [isActive, canWriteCurrent, tasksRef, beginTaskRequest, replaceTask, setNotice, reloadAssets],
  )
  return {
    ...catalog.publicState,
    ...form.publicState,
    setCamera: (camera) => catalog.setDraft((current) => current && { ...current, camera }),
    ...submit.publicState,
    ...recover.publicState,
    ...retry.publicState,
    ...collect.publicState,
    ...results.publicState,
    tasks: store.tasks,
    applyReceipt,
    notice: session.notice,
    busyKey: session.busyKey,
  }
}
