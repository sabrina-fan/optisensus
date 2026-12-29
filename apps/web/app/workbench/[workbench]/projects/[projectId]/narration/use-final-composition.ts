import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { fetchFinalCompositions, finalErrorInfo } from '../../../../../../lib/jm-final-client.ts'
import type { JmFinalCompositionsState } from '../../../../../../lib/jm-final-types.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { useLatestResource } from './use-latest-request.ts'
import { useAuthoringScope } from './use-authoring-scope.ts'
import type { AuthoringScope, AuthoringTarget } from './authoring-scope.ts'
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
  return useLatestResource<JmFinalCompositionsState | null>({
    target: taskId ? [workspaceId, projectId, taskId].join('\0') : null,
    revision: taskVersion,
    initial: null,
    resetOnTargetChange: true,
    errorOf: (cause) => finalErrorInfo(cause).message,
    load: () => fetchFinalCompositions(workspaceId, projectId, taskId),
  })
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

function useFinalCompositionLocal(taskId: string, roundKey: string, taskVersion: number): LocalState {
  const [notice, setNotice] = useState<FinalCompositionNotice | null>(null)
  const [action, setAction] = useState<string | null>(null)
  const [authorization, setAuthorization] = useState<Authorization>(null)
  const [preview, setPreview] = useState<FinalCompositionPreview | null>(null)
  useEffect(() => {
    setAction(null)
    setNotice(null)
    setAuthorization(null)
    setPreview(null)
  }, [roundKey, taskId])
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

function finalCompositionContext(options: HookOptions) {
  const task = options.currentTask
  const taskId = task?.id ?? ''
  const taskVersion = task?.version ?? 0
  const roundKey = task?.round_key ?? ''
  const scopeTarget: AuthoringTarget = {
    workspaceId: options.workspaceId,
    projectId: options.projectId,
    taskId: taskId || null,
    taskVersion,
    roundKey: task?.round_key ?? null,
  }
  return { taskId, taskVersion, roundKey, scopeTarget }
}

function finalCompositionRuntime(input: {
  options: HookOptions
  context: ReturnType<typeof finalCompositionContext>
  scope: AuthoringScope
  dataState: DataState
  currentData: JmFinalCompositionsState | null
  local: LocalState
}): FinalCompositionRuntime {
  const { options, context, scope, dataState, currentData, local } = input
  return {
    workspaceId: options.workspaceId,
    projectId: options.projectId,
    taskId: context.taskId,
    taskVersion: context.taskVersion,
    scope,
    canWrite: options.canWrite,
    busy: options.busy,
    data: currentData,
    action: local.action,
    onChanged: options.onChanged,
    setData: dataState.setData,
    setAction: local.setAction,
    setNotice: local.setNotice,
    setPreview: local.setPreview,
    authorization: local.authorization,
    setAuthorization: local.setAuthorization,
  }
}

export function useFinalComposition(options: HookOptions): FinalCompositionState {
  const context = finalCompositionContext(options)
  const scope = useAuthoringScope(context.scopeTarget)
  const dataState = useFinalCompositionData(
    options.workspaceId,
    options.projectId,
    context.taskId,
    context.taskVersion,
  )
  const local = useFinalCompositionLocal(context.taskId, context.roundKey, context.taskVersion)
  const currentData = dataState.data?.taskId === context.taskId ? dataState.data : null
  const runtime = finalCompositionRuntime({ options, context, scope, dataState, currentData, local })
  return {
    data: currentData,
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
