'use client'

import { useEffect, useEffectEvent } from 'react'
import { fetchReferenceState } from '../../../../../../lib/jm-reference-client.ts'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { EMPTY_ROLE_ERRORS, type ReferenceStorage } from './use-reference-storage.ts'
import { useLatestRequest } from './use-latest-request.ts'

type ReferenceLoadOptions = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
}

function resetReferenceStorage(storage: ReferenceStorage) {
  storage.setState(null)
  storage.setError(null)
  storage.setRoleErrors(EMPTY_ROLE_ERRORS)
  storage.setLastResults({})
  storage.setPreviewUrls({})
  storage.setWardrobeError(null)
  storage.setWardrobeLastResult(null)
  storage.setWardrobePreviewUrl(null)
  storage.setCopyError(null)
  storage.setReconfirmError(null)
}

export function useReferenceLoad(storage: ReferenceStorage, options: ReferenceLoadOptions) {
  const { workspaceId, projectId, currentTask } = options
  const taskId = currentTask?.id ?? null
  const taskVersion = currentTask?.version ?? 0
  const { refreshNonce, previewRequests, previousTaskId, setLoading, setState, setError } = storage
  const requests = useLatestRequest()
  const reset = useEffectEvent(() => resetReferenceStorage(storage))
  useEffect(() => {
    previewRequests.invalidate()
    if (previousTaskId.current !== taskId) {
      previousTaskId.current = taskId
      reset()
    }
    if (!taskId) {
      requests.invalidate()
      setLoading(false)
      return
    }
    const ticket = requests.begin()
    setLoading(true)
    fetchReferenceState(workspaceId, projectId, taskId)
      .then((loaded) => {
        if (!requests.isCurrent(ticket)) return
        setState(loaded)
        setError(null)
      })
      .catch((loadError: unknown) => {
        if (requests.isCurrent(ticket)) setError(errorMessageOf(loadError))
      })
      .finally(() => {
        if (requests.isCurrent(ticket)) setLoading(false)
      })
    return () => {
      requests.invalidate()
    }
  }, [
    projectId,
    refreshNonce,
    taskId,
    taskVersion,
    workspaceId,
    previewRequests,
    previousTaskId,
    setLoading,
    setState,
    setError,
    requests,
  ])
}
