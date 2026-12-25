'use client'

import { videoTasksStorageKey } from '../../../../../../lib/video-generation-tasks.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import { useVideoCatalog } from './use-video-catalog.ts'
import { useVideoCollect } from './use-video-collect.ts'
import { useVideoForm } from './use-video-form.ts'
import { useVideoRecover, useVideoRetry } from './use-video-recovery.ts'
import { useVideoResults } from './use-video-results.ts'
import { useVideoSession } from './use-video-session.ts'
import { useVideoSubmit } from './use-video-submit.ts'
import { useVideoTaskStore } from './use-video-task-store.ts'

export { VIDEO_POLL_INTERVAL_MS } from './video-workspace-types.ts'
export type { VideoPreview } from './video-workspace-types.ts'

export function useVideoWorkspace(
  workspaceId: string,
  projectId: string,
  canWrite: boolean,
): VideoWorkspaceController {
  const session = useVideoSession(workspaceId, projectId, canWrite)
  const catalog = useVideoCatalog(workspaceId, projectId)
  const store = useVideoTaskStore(videoTasksStorageKey(workspaceId, projectId))
  const form = useVideoForm(catalog, session)
  const submit = useVideoSubmit(session, catalog, form, store)
  const recover = useVideoRecover(session, catalog, store)
  const retry = useVideoRetry(session, catalog, store)
  const collect = useVideoCollect(session, catalog, store)
  const results = useVideoResults(session)
  return {
    ...catalog.publicState,
    ...form.publicState,
    ...submit.publicState,
    ...recover.publicState,
    ...retry.publicState,
    ...collect.publicState,
    ...results.publicState,
    tasks: store.tasks,
    notice: session.notice,
    busyKey: session.busyKey,
  }
}
