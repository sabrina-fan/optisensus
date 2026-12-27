'use client'

import { useEffect, useEffectEvent } from 'react'
import { fetchReferenceState } from '../../../../../../lib/jm-reference-client.ts'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { EMPTY_ROLE_ERRORS, type ReferenceStorage } from './use-reference-storage.ts'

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
  const { refreshNonce, previewEpoch, previousTaskId, setLoading, setState, setError } = storage
  const reset = useEffectEvent(() => resetReferenceStorage(storage))
  useEffect(() => {
    previewEpoch.current += 1
    if (previousTaskId.current !== taskId) {
      previousTaskId.current = taskId
      reset()
    }
    if (!taskId) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    fetchReferenceState(workspaceId, projectId, taskId)
      .then((loaded) => {
        if (cancelled) return
        setState(loaded)
        setError(null)
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(errorMessageOf(loadError))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    projectId,
    refreshNonce,
    taskId,
    taskVersion,
    workspaceId,
    previewEpoch,
    previousTaskId,
    setLoading,
    setState,
    setError,
  ])
}
