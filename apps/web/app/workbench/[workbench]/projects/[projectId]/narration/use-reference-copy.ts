'use client'

import { useCallback } from 'react'
import { copyAppearance } from '../../../../../../lib/jm-reference-client.ts'
import { appearanceCopyNotice } from '../../../../../../lib/jm-reference-form.ts'
import type { AppearanceCopyRequest } from '../../../../../../lib/jm-reference-types.ts'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import type { ReferenceStorage } from './use-reference-storage.ts'

type CopyActionOptions = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  setBusy: (busy: boolean) => void
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  onCopiedTask: (task: JmTask) => Promise<void>
}

export function useReferenceCopyAction(storage: ReferenceStorage, options: CopyActionOptions) {
  const { workspaceId, projectId, currentTask, canWrite, setBusy, setNotice, reloadTasks, onCopiedTask } =
    options
  return useCallback(
    (input: { name: string | null; segmentOutfits: AppearanceCopyRequest['segmentOutfits'] }) => {
      if (!canWrite || !currentTask) return
      const task = currentTask
      setNotice(null)
      storage.setCopyError(null)
      setBusy(true)
      void copyAppearance(workspaceId, projectId, task.id, {
        expectedVersion: task.version,
        ...(input.name === null ? {} : { name: input.name }),
        segmentOutfits: input.segmentOutfits,
      })
        .then(async (copiedTask) => {
          await onCopiedTask(copiedTask)
          await reloadTasks().catch(() => undefined)
          setNotice({ tone: 'ok', text: appearanceCopyNotice({ version: copiedTask.version }) })
        })
        .catch((copyFailure: unknown) => {
          const message = errorMessageOf(copyFailure)
          storage.setCopyError(message)
          setNotice({ tone: 'error', text: message })
        })
        .finally(() => {
          setBusy(false)
        })
    },
    [canWrite, currentTask, onCopiedTask, projectId, reloadTasks, setBusy, setNotice, storage, workspaceId],
  )
}
