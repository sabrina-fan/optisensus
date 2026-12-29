'use client'

import { useCallback } from 'react'
import { extractWardrobe, fetchWardrobeReadGrant } from '../../../../../../lib/jm-reference-client.ts'
import { wardrobeNotice } from '../../../../../../lib/jm-reference-form.ts'
import type { ReferenceCrop } from '../../../../../../lib/jm-reference-types.ts'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import type { ReferenceStorage } from './use-reference-storage.ts'
import { runAuthoringTask, type AuthoringLease, type AuthoringScope } from './authoring-scope.ts'

type WardrobeActionOptions = {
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

async function finishWardrobeExtract(
  result: Awaited<ReturnType<typeof extractWardrobe>>,
  lease: AuthoringLease,
  input: {
    storage: ReferenceStorage
    authoring: AuthoringScope
    onTaskChanged: () => Promise<void>
    reloadTasks: () => Promise<void>
    setNotice: (notice: NarrationNotice | null) => void
  },
) {
  const { storage, authoring, onTaskChanged, reloadTasks, setNotice } = input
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
  if (!authoring.isActive(lease)) return
  await reloadTasks().catch(() => undefined)
  if (!authoring.isActive(lease)) return
  setNotice({
    tone: 'ok',
    text: wardrobeNotice({ cacheHit: result.cacheHit, taskVersion: result.taskVersion }),
  })
}

function useWardrobeExtract(storage: ReferenceStorage, options: WardrobeActionOptions) {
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
  return useCallback(
    (crop: ReferenceCrop | null) => {
      if (!canWrite || !currentTask) return
      const task = currentTask
      void runAuthoringTask({
        scope: authoring,
        key: 'reference-wardrobe',
        exclusive: true,
        start: () => {
          setNotice(null)
          storage.setWardrobeError(null)
          setBusy(true)
        },
        work: () => extractWardrobe(workspaceId, projectId, task.id, { expectedVersion: task.version, crop }),
        success: (result, lease) =>
          finishWardrobeExtract(result, lease, {
            storage,
            authoring,
            onTaskChanged,
            reloadTasks,
            setNotice,
          }),
        failure: (extractError) => {
          const message = errorMessageOf(extractError)
          storage.setWardrobeError(message)
          setNotice({ tone: 'error', text: message })
        },
        finish: () => setBusy(false),
      })
    },
    [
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
    ],
  )
}

function useWardrobePreview(storage: ReferenceStorage, options: WardrobeActionOptions) {
  const { authoring, workspaceId, projectId, currentTask, canWrite, setNotice } = options
  return useCallback(() => {
    if (!canWrite || !currentTask) return
    const task = currentTask
    const request = storage.previewRequests.begin()
    const ticket = authoring.capture()
    const current = () =>
      authoring.isCurrent(ticket) && authoring.isTask(task.id) && storage.previewRequests.isCurrent(request)
    void fetchWardrobeReadGrant(workspaceId, projectId, task.id)
      .then((grant) => {
        if (current()) storage.setWardrobePreviewUrl(grant.url)
      })
      .catch((grantError: unknown) => {
        if (!current()) return
        const message = errorMessageOf(grantError)
        storage.setWardrobeError(message)
        setNotice({ tone: 'error', text: message })
      })
  }, [authoring, canWrite, currentTask, projectId, setNotice, storage, workspaceId])
}

export function useReferenceWardrobeActions(storage: ReferenceStorage, options: WardrobeActionOptions) {
  const extractWardrobe = useWardrobeExtract(storage, options)
  const previewWardrobe = useWardrobePreview(storage, options)
  return { extractWardrobe, previewWardrobe }
}
