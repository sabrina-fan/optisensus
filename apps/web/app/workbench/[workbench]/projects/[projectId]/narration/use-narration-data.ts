import { useCallback, useEffect, useState } from 'react'
import {
  errorMessageOf,
  fetchNarrationLibraries,
  fetchNarrationModels,
  fetchNarrationTasks,
} from '../../../../../../lib/narration-client.ts'
import type { JmLibrary, JmModels, JmTaskSummary } from '../../../../../../lib/narration-types.ts'

export type NarrationDataState = {
  models: JmModels | null
  libraries: JmLibrary[]
  tasks: JmTaskSummary[]
  loading: boolean
  error: string | null
  reloadModels: () => Promise<JmModels>
  reloadLibraries: () => Promise<void>
  reloadTasks: () => Promise<void>
}

export function useNarrationData(workspaceId: string, projectId: string): NarrationDataState {
  const [models, setModels] = useState<JmModels | null>(null)
  const [libraries, setLibraries] = useState<JmLibrary[]>([])
  const [tasks, setTasks] = useState<JmTaskSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const reloadModels = useCallback(async (): Promise<JmModels> => {
    const data = await fetchNarrationModels(workspaceId)
    setModels(data)
    return data
  }, [workspaceId])
  const reloadLibraries = useCallback(async (): Promise<void> => {
    const data = await fetchNarrationLibraries(workspaceId)
    setLibraries(data.libraries)
  }, [workspaceId])
  const reloadTasks = useCallback(async (): Promise<void> => {
    setTasks(await fetchNarrationTasks(workspaceId, projectId))
  }, [workspaceId, projectId])
  useEffect(() => {
    let cancelled = false
    async function load(): Promise<void> {
      setLoading(true)
      setError(null)
      try {
        const [modelData, libraryData, taskData] = await Promise.all([
          fetchNarrationModels(workspaceId),
          fetchNarrationLibraries(workspaceId),
          fetchNarrationTasks(workspaceId, projectId),
        ])
        if (cancelled) return
        setModels(modelData)
        setLibraries(libraryData.libraries)
        setTasks(taskData)
      } catch (caught) {
        if (!cancelled) setError(errorMessageOf(caught))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [workspaceId, projectId])
  return { models, libraries, tasks, loading, error, reloadModels, reloadLibraries, reloadTasks }
}
