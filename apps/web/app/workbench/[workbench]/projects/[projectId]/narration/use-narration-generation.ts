import { useGenerationProgress } from './use-generation-progress.ts'
import { useAuthoringScope } from './use-authoring-scope.ts'
import { useLatestResource } from './use-latest-request.ts'
import type { AuthoringTarget } from './authoring-scope.ts'
import { useEffect, useState } from 'react'
import { generationKeys } from '../../../../../../lib/narration-generation-api.ts'
import { fetchJmGeneration, jmGenerationErrorInfo } from '../../../../../../lib/jm-generation-client.ts'
import type { JmGenerationView, JmRemakePreview } from '../../../../../../lib/jm-generation-types.ts'
import {
  runCancelRemake,
  runConfirmRemake,
  runDownloadSegment,
  runPreviewRemake,
  runStop,
  runSubmit,
  type GenerationActionDeps,
  type GenerationOptions,
} from './narration-generation-actions.ts'
import type { NarrationGenerationNotice } from './narration-generation-notice.ts'

export type NarrationGenerationState = {
  data: JmGenerationView | null
  loading: boolean
  error: string | null
  notice: NarrationGenerationNotice | null
  action: string | null
  stopReason: string
  remakePreview: JmRemakePreview | null
  setStopReason: (value: string) => void
  reload: () => void
  submit: (segmentIndex: number, priceVersion?: string) => void
  replace: (segmentIndex: number, priceVersion?: string) => void
  refresh: (attemptId?: string) => void
  stop: () => void
  previewRemake: (segmentIndex: number) => void
  confirmRemake: (preview: JmRemakePreview) => void
  cancelRemake: (segmentIndex: number) => void
  downloadSegment: (segmentIndex: number, versionNumber: number | null) => void
}

function useGenerationData(workspaceId: string, projectId: string, taskId: string, taskVersion: number) {
  return useLatestResource<JmGenerationView | null>({
    target: taskId ? [workspaceId, projectId, taskId].join('\0') : null,
    revision: taskVersion,
    initial: null,
    resetOnTargetChange: true,
    errorOf: (cause) => jmGenerationErrorInfo(cause).message,
    load: () => fetchJmGeneration(workspaceId, projectId, taskId),
  })
}

function useGenerationLocalState(taskId: string, roundKey: string, loadedVersion: number | undefined) {
  const [notice, setNotice] = useState<NarrationGenerationNotice | null>(null)
  const [action, setAction] = useState<string | null>(null)
  const [stopReason, setStopReason] = useState('')
  const [remakePreview, setRemakePreview] = useState<JmRemakePreview | null>(null)
  useEffect(() => {
    setNotice(null)
    setAction(null)
    setStopReason('')
    setRemakePreview(null)
  }, [roundKey, taskId])
  useEffect(() => {
    setRemakePreview((current) => {
      if (current === null || loadedVersion === undefined) return current
      return current.taskVersion !== loadedVersion ? null : current
    })
  }, [loadedVersion])
  return { notice, setNotice, action, setAction, stopReason, setStopReason, remakePreview, setRemakePreview }
}

function generationContext(options: GenerationOptions) {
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

function useGenerationActions(
  options: GenerationOptions,
  dataState: ReturnType<typeof useGenerationData>,
  context: ReturnType<typeof generationContext>,
  scope: ReturnType<typeof useAuthoringScope>,
) {
  const { taskId, roundKey } = context
  const local = useGenerationLocalState(taskId, roundKey, dataState.data?.taskVersion)
  const deps: GenerationActionDeps = {
    options,
    dataState: {
      data: dataState.data?.taskId === taskId ? dataState.data : null,
      setData: (view) => dataState.setData(view),
      reload: dataState.reload,
    },
    taskId,
    scope,
    get keys() {
      return generationKeys(window.sessionStorage)
    },
    action: local.action,
    stopReason: local.stopReason,
    setNotice: local.setNotice,
    setAction: local.setAction,
    setStopReason: local.setStopReason,
    setRemakePreview: local.setRemakePreview,
  }
  const progress = useGenerationProgress(deps, dataState.loading)
  return {
    notice: local.notice,
    action: progress.checking ? 'checking' : local.action,
    stopReason: local.stopReason,
    remakePreview: local.remakePreview,
    setStopReason: local.setStopReason,
    submit: (segmentIndex: number, priceVersion?: string) =>
      runSubmit(deps, 'generate', segmentIndex, priceVersion),
    replace: (segmentIndex: number, priceVersion?: string) =>
      runSubmit(deps, 'replace', segmentIndex, priceVersion),
    refresh: progress.refresh,
    stop: () => runStop(deps),
    previewRemake: (segmentIndex: number) => runPreviewRemake(deps, segmentIndex),
    confirmRemake: (preview: JmRemakePreview) => runConfirmRemake(deps, preview),
    cancelRemake: (segmentIndex: number) => runCancelRemake(deps, segmentIndex),
    downloadSegment: (segmentIndex: number, versionNumber: number | null) =>
      runDownloadSegment(deps, segmentIndex, versionNumber),
  }
}

export function useNarrationGeneration(options: GenerationOptions): NarrationGenerationState {
  const context = generationContext(options)
  const { taskId, taskVersion } = context
  const scope = useAuthoringScope(context.scopeTarget)
  const dataState = useGenerationData(options.workspaceId, options.projectId, taskId, taskVersion)
  const controller = useGenerationActions(options, dataState, context, scope)
  return {
    data: dataState.data?.taskId === taskId ? dataState.data : null,
    loading: dataState.loading,
    error: dataState.error,
    reload: dataState.reload,
    ...controller,
  }
}
