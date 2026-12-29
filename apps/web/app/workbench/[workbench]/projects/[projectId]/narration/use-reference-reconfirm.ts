'use client'

import { useCallback } from 'react'
import { reconfirmReferences } from '../../../../../../lib/jm-reference-client.ts'
import { referenceReconfirmNotice } from '../../../../../../lib/jm-reference-form.ts'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import type { ReferenceStorage } from './use-reference-storage.ts'
import { runAuthoringTask, type AuthoringScope } from './authoring-scope.ts'

type ReconfirmActionOptions = {
  authoring: AuthoringScope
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
  const {
    authoring,
    workspaceId,
    projectId,
    currentTask,
    canWrite,
    setBusy,
    setNotice,
    reloadTasks,
    onTaskChanged,
  } = options
  return useCallback(() => {
    if (!canWrite || !currentTask) return
    const task = currentTask
    void runAuthoringTask({
      scope: authoring,
      key: 'reference-reconfirm',
      exclusive: true,
      start: () => {
        setNotice(null)
        storage.setReconfirmError(null)
        setBusy(true)
      },
      work: () => reconfirmReferences(workspaceId, projectId, task.id, { expectedVersion: task.version }),
      success: async (result, lease) => {
        storage.setState(result.state)
        await onTaskChanged()
        if (!authoring.isActive(lease)) return
        await reloadTasks().catch(() => undefined)
        if (!authoring.isActive(lease)) return
        setNotice({ tone: 'ok', text: referenceReconfirmNotice(result) })
      },
      failure: (reconfirmError) => {
        const message = errorMessageOf(reconfirmError)
        storage.setReconfirmError(message)
        setNotice({ tone: 'error', text: message })
      },
      finish: () => setBusy(false),
    })
  }, [
    authoring,
    canWrite,
    currentTask,
    onTaskChanged,
    projectId,
    reloadTasks,
    setBusy,
    setNotice,
    storage,
    workspaceId,
  ])
}
