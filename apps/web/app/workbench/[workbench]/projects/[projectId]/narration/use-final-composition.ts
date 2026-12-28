import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { fetchFinalCompositions, finalErrorInfo } from '../../../../../../lib/jm-final-client.ts'
import type { JmFinalCompositionsState } from '../../../../../../lib/jm-final-types.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import {
  runComposeAction,
  runDownloadAction,
  runPreviewAction,
  type Authorization,
  type FinalCompositionNotice,
  type FinalCompositionPreview,
  type FinalCompositionRuntime,
} from './final-composition-actions.ts'

export type { FinalCompositionNotice, FinalCompositionPreview } from './final-composition-actions.ts'

export type FinalCompositionState = {
  data: JmFinalCompositionsState | null
  loading: boolean
  error: string | null
  reload: () => void
  notice: FinalCompositionNotice | null
  action: string | null
  authorization: Authorization
  setAuthorization: (value: Authorization) => void
  preview: FinalCompositionPreview | null
  compose: () => void
  previewComposition: (compositionId: string) => void
  downloadComposition: (compositionId: string, fileName: string) => void
}

type HookOptions = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  busy: boolean
  onChanged: () => void
}

type DataState = {
  data: JmFinalCompositionsState | null
  setData: Dispatch<SetStateAction<JmFinalCompositionsState | null>>
  loading: boolean
  error: string | null
  reload: () => void
}

function useFinalCompositionData(
  workspaceId: string,
  projectId: string,
  taskId: string,
  taskVersion: number,
): DataState {
  const [data, setData] = useState<JmFinalCompositionsState | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  useEffect(() => {
    if (taskId.length === 0) {
      setData(null)
      setError(null)
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    setError(null)
    fetchFinalCompositions(workspaceId, projectId, taskId)
      .then((loaded) => {
        if (active) setData(loaded)
      })
      .catch((cause: unknown) => {
        if (active) setError(finalErrorInfo(cause).message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [workspaceId, projectId, taskId, taskVersion, reloadToken])
  return {
    data,
    setData,
    loading,
    error,
    reload: () => setReloadToken((value) => value + 1),
  }
}

type LocalState = {
  notice: FinalCompositionNotice | null
  action: string | null
  authorization: Authorization
  preview: FinalCompositionPreview | null
  setNotice: Dispatch<SetStateAction<FinalCompositionNotice | null>>
  setAction: Dispatch<SetStateAction<string | null>>
  setAuthorization: Dispatch<SetStateAction<Authorization>>
  setPreview: Dispatch<SetStateAction<FinalCompositionPreview | null>>
}

function useFinalCompositionLocal(taskId: string, taskVersion: number): LocalState {
  const [notice, setNotice] = useState<FinalCompositionNotice | null>(null)
  const [action, setAction] = useState<string | null>(null)
  const [authorization, setAuthorization] = useState<Authorization>(null)
  const [preview, setPreview] = useState<FinalCompositionPreview | null>(null)
  useEffect(() => {
    setNotice(null)
    setAuthorization(null)
    setPreview(null)
  }, [taskId])
  useEffect(() => {
    setAuthorization(null)
  }, [taskId, taskVersion])
  return {
    notice,
    action,
    authorization,
    preview,
    setNotice,
    setAction,
    setAuthorization,
    setPreview,
  }
}

export function useFinalComposition(options: HookOptions): FinalCompositionState {
  const taskId = options.currentTask?.id ?? ''
  const taskVersion = options.currentTask?.version ?? 0
  const dataState = useFinalCompositionData(options.workspaceId, options.projectId, taskId, taskVersion)
  const local = useFinalCompositionLocal(taskId, taskVersion)
  const runtime: FinalCompositionRuntime = {
    workspaceId: options.workspaceId,
    projectId: options.projectId,
    taskId,
    taskVersion,
    canWrite: options.canWrite,
    busy: options.busy,
    data: dataState.data,
    action: local.action,
    onChanged: options.onChanged,
    setData: dataState.setData,
    setAction: local.setAction,
    setNotice: local.setNotice,
    setPreview: local.setPreview,
    authorization: local.authorization,
    setAuthorization: local.setAuthorization,
  }
  return {
    data: dataState.data,
    loading: dataState.loading,
    error: dataState.error,
    reload: dataState.reload,
    notice: local.notice,
    action: local.action,
    authorization: local.authorization,
    setAuthorization: local.setAuthorization,
    preview: local.preview,
    compose: () => {
      void runComposeAction(runtime)
    },
    previewComposition: (compositionId) => {
      void runPreviewAction(runtime, compositionId)
    },
    downloadComposition: (compositionId, fileName) => {
      void runDownloadAction(runtime, compositionId, fileName)
    },
  }
}
