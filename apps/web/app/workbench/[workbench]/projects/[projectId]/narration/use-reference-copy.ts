'use client'

import { useCallback } from 'react'
import { copyAppearance } from '../../../../../../lib/jm-reference-client.ts'
import { appearanceCopyNotice } from '../../../../../../lib/jm-reference-form.ts'
import type { AppearanceCopyRequest } from '../../../../../../lib/jm-reference-types.ts'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import type { ReferenceStorage } from './use-reference-storage.ts'
import { runAuthoringTask, type AuthoringScope } from './authoring-scope.ts'

type CopyActionOptions = {
  authoring: AuthoringScope
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  setBusy: (busy: boolean) => void
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  onCopiedTask: (task: JmTask) => Promise<void>
}

function copyCurrentAppearance(
  workspaceId: string,
  projectId: string,
  task: JmTask,
  input: { name: string | null; segmentOutfits: AppearanceCopyRequest['segmentOutfits'] },
) {
  return copyAppearance(workspaceId, projectId, task.id, {
    expectedVersion: task.version,
    ...(input.name === null ? {} : { name: input.name }),
    segmentOutfits: input.segmentOutfits,
  })
}

export function useReferenceCopyAction(storage: ReferenceStorage, options: CopyActionOptions) {
  const {
    authoring,
    workspaceId,
    projectId,
    currentTask,
    canWrite,
    setBusy,
    setNotice,
    reloadTasks,
    onCopiedTask,
  } = options
  return useCallback(
    (input: { name: string | null; segmentOutfits: AppearanceCopyRequest['segmentOutfits'] }) => {
      if (!canWrite || !currentTask) return
      const task = currentTask
      void runAuthoringTask({
        scope: authoring,
        key: 'reference-copy',
        exclusive: true,
        start: () => {
          setNotice(null)
          storage.setCopyError(null)
          setBusy(true)
        },
        work: () => copyCurrentAppearance(workspaceId, projectId, task, input),
        success: async (copiedTask, lease) => {
          authoring.transitionTask(lease, copiedTask)
          await onCopiedTask(copiedTask)
          if (!authoring.isActive(lease)) return
          await reloadTasks().catch(() => undefined)
          if (!authoring.isActive(lease)) return
          setNotice({ tone: 'ok', text: appearanceCopyNotice({ version: copiedTask.version }) })
        },
        failure: (copyFailure) => {
          const message = errorMessageOf(copyFailure)
          storage.setCopyError(message)
          setNotice({ tone: 'error', text: message })
        },
        finish: () => setBusy(false),
      })
    },
    [
      authoring,
      canWrite,
      currentTask,
      onCopiedTask,
      projectId,
      reloadTasks,
      setBusy,
      setNotice,
      storage,
      workspaceId,
    ],
  )
}
