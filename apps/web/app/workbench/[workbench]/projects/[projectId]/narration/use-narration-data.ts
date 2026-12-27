import { useCallback, useEffect, useRef, useState } from 'react'
import {
  errorMessageOf,
  fetchNarrationLibraries,
  fetchNarrationModels,
  fetchNarrationTasks,
} from '../../../../../../lib/narration-client.ts'
import { fetchNarrationTaskTrash } from '../../../../../../lib/narration-recycle-client.ts'
import type {
  JmLibrary,
  JmLibraries,
  JmModels,
  JmTaskSummary,
  JmTaskTrashEntry,
} from '../../../../../../lib/narration-types.ts'

export type NarrationDataState = {
  models: JmModels | null
  libraries: JmLibrary[]
  defaultLibraryId: string | null
  tasks: JmTaskSummary[]
  trash: JmTaskTrashEntry[]
  loading: boolean
  error: string | null
  retry: () => void
  reloadModels: () => Promise<JmModels>
  reloadLibraries: () => Promise<void>
  reloadTasks: () => Promise<void>
  reloadTrash: () => Promise<void>
}

type NarrationDataSnapshot = {
  models: JmModels
  libraries: JmLibrary[]
  defaultLibraryId: string | null
  tasks: JmTaskSummary[]
  trash: JmTaskTrashEntry[]
}

async function loadNarrationData(workspaceId: string, projectId: string): Promise<NarrationDataSnapshot> {
  const [models, libraryData, tasks, trash] = await Promise.all([
    fetchNarrationModels(workspaceId),
    fetchNarrationLibraries(workspaceId),
    fetchNarrationTasks(workspaceId, projectId),
    fetchNarrationTaskTrash(workspaceId, projectId),
  ])
  return { models, ...libraryData, tasks, trash }
}

export function useNarrationData(workspaceId: string, projectId: string): NarrationDataState {
  const [models, setModels] = useState<JmModels | null>(null)
  const [libraryData, setLibraries] = useState<JmLibraries>({ libraries: [], defaultLibraryId: null })
  const [tasks, setTasks] = useState<JmTaskSummary[]>([])
  const [trash, setTrash] = useState<JmTaskTrashEntry[]>([])
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const { modelSequence, reloadModels } = useModelReload(workspaceId, setModels)
  const reloadLibraries = useCallback(async (): Promise<void> => {
    const data = await fetchNarrationLibraries(workspaceId)
    setLibraries(data)
  }, [workspaceId])
  const reloadTasks = useCallback(async (): Promise<void> => {
    setTasks(await fetchNarrationTasks(workspaceId, projectId))
  }, [workspaceId, projectId])
  const reloadTrash = useCallback(async (): Promise<void> => {
    setTrash(await fetchNarrationTaskTrash(workspaceId, projectId))
  }, [workspaceId, projectId])
  useEffect(() => {
    let cancelled = false
    async function load(): Promise<void> {
      const request = ++modelSequence.current
      setLoading(true)
      setError(null)
      try {
        const snapshot = await loadNarrationData(workspaceId, projectId)
        if (cancelled) return
        if (request === modelSequence.current) setModels(snapshot.models)
        setLibraries({ libraries: snapshot.libraries, defaultLibraryId: snapshot.defaultLibraryId })
        setTasks(snapshot.tasks)
        setTrash(snapshot.trash)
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
  }, [workspaceId, projectId, attempt, modelSequence])
  return {
    retry: () => setAttempt((value) => value + 1),
    models,
    ...libraryData,
    tasks,
    trash,
    loading,
    error,
    reloadModels,
    reloadLibraries,
    reloadTasks,
    reloadTrash,
  }
}

function useModelReload(workspaceId: string, setModels: (models: JmModels | null) => void) {
  const modelSequence = useRef(0)
  const reloadModels = useCallback(async (): Promise<JmModels> => {
    const request = ++modelSequence.current
    setModels(null)
    const data = await fetchNarrationModels(workspaceId)
    if (request === modelSequence.current) setModels(data)
    return data
  }, [workspaceId, setModels])
  return { modelSequence, reloadModels }
}
