'use client'

import { useCallback } from 'react'
import { reconfirmReferences } from '../../../../../../lib/jm-reference-client.ts'
import { referenceReconfirmNotice } from '../../../../../../lib/jm-reference-form.ts'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import type { ReferenceStorage } from './use-reference-storage.ts'

type ReconfirmActionOptions = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  setBusy: (busy: boolean) => void
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  onTaskChanged: () => Promise<void>
}

export function useReferenceReconfirmAction(storage: ReferenceStorage, options: ReconfirmActionOptions) {
  const { workspaceId, projectId, currentTask, canWrite, setBusy, setNotice, reloadTasks, onTaskChanged } =
    options
  return useCallback(() => {
    if (!canWrite || !currentTask) return
    const task = currentTask
    setNotice(null)
    storage.setReconfirmError(null)
    setBusy(true)
    void reconfirmReferences(workspaceId, projectId, task.id, { expectedVersion: task.version })
      .then(async (result) => {
        storage.setState(result.state)
        await onTaskChanged()
        await reloadTasks().catch(() => undefined)
        setNotice({ tone: 'ok', text: referenceReconfirmNotice(result) })
      })
      .catch((reconfirmError: unknown) => {
        const message = errorMessageOf(reconfirmError)
        storage.setReconfirmError(message)
        setNotice({ tone: 'error', text: message })
      })
      .finally(() => {
        setBusy(false)
      })
  }, [canWrite, currentTask, onTaskChanged, projectId, reloadTasks, setBusy, setNotice, storage, workspaceId])
}
