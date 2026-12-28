'use client'

import { useCallback, useEffect, useState } from 'react'
import { emptyImageCreationDraft, imageGenerationProfiles } from '../../../lib/image-creation-model.ts'
import { loadImageCreationState, saveImageCreationState } from '../../../lib/image-creation-storage.ts'
import type { ImageCreationDraft, ImageCreationTask } from '../../../lib/image-creation-types.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'

function storedStateFor(storageScope: string, projectId: string) {
  if (!storageScope || !projectId) {
    return { draft: emptyImageCreationDraft(), tasks: [] as ImageCreationTask[] }
  }
  const stored = loadImageCreationState(storageScope, projectId)
  return stored ?? { draft: emptyImageCreationDraft(), tasks: [] }
}

export function useImageSession(
  storageScope: string,
  projectId: string,
  capabilities: readonly ModelCapability[],
  capabilitiesLoading: boolean,
) {
  const key = `${storageScope}:${projectId}`
  const [loadedKey, setLoadedKey] = useState('')
  const [draft, setDraft] = useState<ImageCreationDraft>(emptyImageCreationDraft)
  const [tasks, setTasks] = useState<ImageCreationTask[]>([])
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)

  useEffect(() => {
    if (!storageScope || !projectId) return
    const loaded = storedStateFor(storageScope, projectId)
    setDraft(loaded.draft)
    setTasks(loaded.tasks)
    setSelectedTaskId(null)
    setLoadedKey(key)
  }, [storageScope, projectId, key])

  useEffect(() => {
    if (loadedKey !== key || !storageScope || !projectId) return
    saveImageCreationState(storageScope, projectId, draft, tasks)
  }, [loadedKey, key, storageScope, projectId, draft, tasks])

  useEffect(() => {
    if (loadedKey !== key || capabilitiesLoading) return
    const profiles = imageGenerationProfiles(capabilities)
    setDraft((current) => {
      if (profiles.some((profile) => profile.profileKey === current.profileKey)) return current
      const first = profiles[0]
      return first ? { ...current, profileKey: first.profileKey } : current
    })
  }, [loadedKey, key, capabilities, capabilitiesLoading])

  const updateDraft = useCallback((patch: Partial<ImageCreationDraft>) => {
    setDraft((current) => ({ ...current, ...patch }))
  }, [])

  return {
    draft,
    setDraft,
    updateDraft,
    tasks,
    setTasks,
    selectedTaskId,
    setSelectedTaskId,
    hydrated: loadedKey === key,
  }
}
