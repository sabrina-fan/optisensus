import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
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
import { useLatestRequest } from './use-latest-request.ts'
import type { LatestRequestGate } from './latest-request.ts'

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

type NarrationDataSetters = {
  setModels: Dispatch<SetStateAction<JmModels | null>>
  setLibraries: Dispatch<SetStateAction<JmLibraries>>
  setTasks: Dispatch<SetStateAction<JmTaskSummary[]>>
  setTrash: Dispatch<SetStateAction<JmTaskTrashEntry[]>>
  setLoading: Dispatch<SetStateAction<boolean>>
  setError: Dispatch<SetStateAction<string | null>>
}

type NarrationDataRequests = {
  initial: LatestRequestGate
  models: LatestRequestGate
  libraries: LatestRequestGate
  tasks: LatestRequestGate
  trash: LatestRequestGate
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

function useNarrationDataRequests(workspaceId: string, projectId: string, setters: NarrationDataSetters) {
  const { setModels, setLibraries, setTasks, setTrash } = setters
  const initial = useLatestRequest()
  const models = useLatestRequest()
  const libraries = useLatestRequest()
  const tasks = useLatestRequest()
  const trash = useLatestRequest()
  const requests = useMemo<NarrationDataRequests>(
    () => ({ initial, models, libraries, tasks, trash }),
    [initial, libraries, models, tasks, trash],
  )
  const reloadModels = useCallback(async (): Promise<JmModels> => {
    const ticket = requests.models.begin()
    setModels(null)
    const data = await fetchNarrationModels(workspaceId)
    if (requests.models.isCurrent(ticket)) setModels(data)
    return data
  }, [requests.models, setModels, workspaceId])
  const reloadLibraries = useCallback(async (): Promise<void> => {
    const ticket = requests.libraries.begin()
    const data = await fetchNarrationLibraries(workspaceId)
    if (requests.libraries.isCurrent(ticket)) setLibraries(data)
  }, [requests.libraries, setLibraries, workspaceId])
  const reloadTasks = useCallback(async (): Promise<void> => {
    const ticket = requests.tasks.begin()
    const data = await fetchNarrationTasks(workspaceId, projectId)
    if (requests.tasks.isCurrent(ticket)) setTasks(data)
  }, [projectId, requests.tasks, setTasks, workspaceId])
  const reloadTrash = useCallback(async (): Promise<void> => {
    const ticket = requests.trash.begin()
    const data = await fetchNarrationTaskTrash(workspaceId, projectId)
    if (requests.trash.isCurrent(ticket)) setTrash(data)
  }, [projectId, requests.trash, setTrash, workspaceId])
  return { requests, reloadModels, reloadLibraries, reloadTasks, reloadTrash }
}

function useInitialNarrationSnapshot(input: {
  workspaceId: string
  projectId: string
  attempt: number
  requests: NarrationDataRequests
  setters: NarrationDataSetters
}) {
  const { workspaceId, projectId, attempt, requests, setters } = input
  const { setError, setLibraries, setLoading, setModels, setTasks, setTrash } = setters
  useEffect(() => {
    const initialTicket = requests.initial.begin()
    const modelTicket = requests.models.begin()
    const libraryTicket = requests.libraries.begin()
    const taskTicket = requests.tasks.begin()
    const trashTicket = requests.trash.begin()
    async function load(): Promise<void> {
      setLoading(true)
      setError(null)
      try {
        const snapshot = await loadNarrationData(workspaceId, projectId)
        if (requests.models.isCurrent(modelTicket)) setModels(snapshot.models)
        if (requests.libraries.isCurrent(libraryTicket)) {
          setLibraries({ libraries: snapshot.libraries, defaultLibraryId: snapshot.defaultLibraryId })
        }
        if (requests.tasks.isCurrent(taskTicket)) setTasks(snapshot.tasks)
        if (requests.trash.isCurrent(trashTicket)) setTrash(snapshot.trash)
      } catch (caught) {
        if (requests.initial.isCurrent(initialTicket)) setError(errorMessageOf(caught))
      } finally {
        if (requests.initial.isCurrent(initialTicket)) setLoading(false)
      }
    }
    void load()
    return () => {
      requests.initial.invalidate()
      requests.models.invalidate()
      requests.libraries.invalidate()
      requests.tasks.invalidate()
      requests.trash.invalidate()
    }
  }, [
    attempt,
    projectId,
    requests,
    setError,
    setLibraries,
    setLoading,
    setModels,
    setTasks,
    setTrash,
    workspaceId,
  ])
}

export function useNarrationData(workspaceId: string, projectId: string): NarrationDataState {
  const [models, setModels] = useState<JmModels | null>(null)
  const [libraryData, setLibraries] = useState<JmLibraries>({ libraries: [], defaultLibraryId: null })
  const [tasks, setTasks] = useState<JmTaskSummary[]>([])
  const [trash, setTrash] = useState<JmTaskTrashEntry[]>([])
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const setters: NarrationDataSetters = {
    setModels,
    setLibraries,
    setTasks,
    setTrash,
    setLoading,
    setError,
  }
  const { requests, reloadModels, reloadLibraries, reloadTasks, reloadTrash } = useNarrationDataRequests(
    workspaceId,
    projectId,
    setters,
  )
  useInitialNarrationSnapshot({ workspaceId, projectId, attempt, requests, setters })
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
