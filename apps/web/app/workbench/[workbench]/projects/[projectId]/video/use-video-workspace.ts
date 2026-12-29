'use client'

import {
  applyVideoCollectResult,
  videoTasksStorageKey,
} from '../../../../../../lib/video-generation-tasks.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import { collectResultNotice } from './video-workspace-outcomes.ts'
import { useVideoCatalog } from './use-video-catalog.ts'
import { useVideoCollect } from './use-video-collect.ts'
import { useVideoForm } from './use-video-form.ts'
import { useVideoRecover, useVideoRetry } from './use-video-recovery.ts'
import { useVideoResults } from './use-video-results.ts'
import { useVideoSession } from './use-video-session.ts'
import { useVideoSubmit } from './use-video-submit.ts'
import { useVideoTaskStore } from './use-video-task-store.ts'

export function useVideoWorkspace(
  workspaceId: string,
  projectId: string,
  canWrite: boolean,
  workbench: 'ic' | 'cy',
): VideoWorkspaceController {
  const session = useVideoSession(workspaceId, projectId, canWrite, workbench)
  const catalog = useVideoCatalog(workspaceId, projectId, workbench)
  const store = useVideoTaskStore(
    (workbench === 'cy' ? 'cy:' : '') + videoTasksStorageKey(workspaceId, projectId),
    catalog.models,
  )
  const form = useVideoForm(catalog, session)
  const submit = useVideoSubmit(session, catalog, form, store)
  const recover = useVideoRecover(session, catalog, store)
  const retry = useVideoRetry(session, catalog, store)
  const collect = useVideoCollect(session, catalog, store)
  const results = useVideoResults(session)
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
    applyReceipt(key, result) {
      session.setNotice(collectResultNotice(result.invocation.status))
      const task = store.tasksRef.current.find((t) => t.idempotencyKey === key)
      if (task)
        store.replaceTask(task.id, (current) =>
          applyVideoCollectResult(current, result, new Date().toISOString()),
        )
      if (result.registered.length) void catalog.reloadAssets()
    },
    notice: session.notice,
    busyKey: session.busyKey,
  }
}
