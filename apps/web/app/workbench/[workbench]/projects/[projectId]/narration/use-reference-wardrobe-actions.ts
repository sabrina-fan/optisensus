'use client'

import { useCallback } from 'react'
import { extractWardrobe, fetchWardrobeReadGrant } from '../../../../../../lib/jm-reference-client.ts'
import { wardrobeNotice } from '../../../../../../lib/jm-reference-form.ts'
import type { ReferenceCrop } from '../../../../../../lib/jm-reference-types.ts'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import type { ReferenceStorage } from './use-reference-storage.ts'

type WardrobeActionOptions = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  setBusy: (busy: boolean) => void
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
  onTaskChanged: () => Promise<void>
}

function useWardrobeExtract(storage: ReferenceStorage, options: WardrobeActionOptions) {
  const { workspaceId, projectId, currentTask, canWrite, setBusy, setNotice, reloadTasks, onTaskChanged } =
    options
  return useCallback(
    (crop: ReferenceCrop | null) => {
      if (!canWrite || !currentTask) return
      const task = currentTask
      setNotice(null)
      storage.setWardrobeError(null)
      setBusy(true)
      void extractWardrobe(workspaceId, projectId, task.id, { expectedVersion: task.version, crop })
        .then(async (result) => {
          storage.setState((previous) =>
            previous
              ? {
                  ...previous,
                  taskVersion: result.taskVersion,
                  firstSegmentWardrobe: result.firstSegmentWardrobe,
                }
              : previous,
          )
          storage.setWardrobeLastResult(result)
          storage.setWardrobePreviewUrl(null)
          await onTaskChanged()
          await reloadTasks().catch(() => undefined)
          setNotice({
            tone: 'ok',
            text: wardrobeNotice({ cacheHit: result.cacheHit, taskVersion: result.taskVersion }),
          })
        })
        .catch((extractError: unknown) => {
          const message = errorMessageOf(extractError)
          storage.setWardrobeError(message)
          setNotice({ tone: 'error', text: message })
        })
        .finally(() => {
          setBusy(false)
        })
    },
    [canWrite, currentTask, onTaskChanged, projectId, reloadTasks, setBusy, setNotice, storage, workspaceId],
  )
}

function useWardrobePreview(storage: ReferenceStorage, options: WardrobeActionOptions) {
  const { workspaceId, projectId, currentTask, canWrite, setNotice } = options
  return useCallback(() => {
    if (!canWrite || !currentTask) return
    const task = currentTask
    const epoch = storage.previewEpoch.current
    void fetchWardrobeReadGrant(workspaceId, projectId, task.id)
      .then((grant) => {
        if (epoch === storage.previewEpoch.current) storage.setWardrobePreviewUrl(grant.url)
      })
      .catch((grantError: unknown) => {
        if (epoch !== storage.previewEpoch.current) return
        const message = errorMessageOf(grantError)
        storage.setWardrobeError(message)
        setNotice({ tone: 'error', text: message })
      })
  }, [canWrite, currentTask, projectId, setNotice, storage, workspaceId])
}

export function useReferenceWardrobeActions(storage: ReferenceStorage, options: WardrobeActionOptions) {
  const extractWardrobe = useWardrobeExtract(storage, options)
  const previewWardrobe = useWardrobePreview(storage, options)
  return { extractWardrobe, previewWardrobe }
}
