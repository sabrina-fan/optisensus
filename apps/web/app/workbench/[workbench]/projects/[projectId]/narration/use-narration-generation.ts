import { useGenerationProgress } from './use-generation-progress.ts'
import { useJmCny } from './JmMoney.tsx'
import { useEffect, useRef, useState } from 'react'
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
  const [data, setData] = useState<JmGenerationView | null>(null)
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
    setData((previous) => (previous?.taskId === taskId ? previous : null))
    setLoading(true)
    setError(null)
    fetchJmGeneration(workspaceId, projectId, taskId)
      .then((loaded) => {
        if (active) setData(loaded)
      })
      .catch((cause: unknown) => {
        if (active) setError(jmGenerationErrorInfo(cause).message)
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

function useGenerationActions(
  options: GenerationOptions,
  dataState: ReturnType<typeof useGenerationData>,
  taskId: string,
) {
  const [notice, setNotice] = useState<NarrationGenerationNotice | null>(null)
  const [action, setAction] = useState<string | null>(null)
  const [stopReason, setStopReason] = useState('')
  const [remakePreview, setRemakePreview] = useState<JmRemakePreview | null>(null)
  const keysRef = useRef(new Map<string, string>())

  useEffect(() => {
    setNotice(null)
    setAction(null)
    setStopReason('')
    setRemakePreview(null)
  }, [taskId])

  useEffect(() => {
    setRemakePreview((current) => {
      if (current === null) return null
      const version = dataState.data?.taskVersion
      return version !== undefined && current.taskVersion !== version ? null : current
    })
  }, [dataState.data?.taskVersion])

  const deps: GenerationActionDeps = {
    cny: useJmCny(),
    options,
    dataState: {
      data: dataState.data,
      setData: (view) => dataState.setData(view),
      reload: dataState.reload,
    },
    taskId,
    keys: keysRef.current,
    action,
    stopReason,
    setNotice,
    setAction,
    setStopReason,
    setRemakePreview,
  }

  const progress = useGenerationProgress(deps, dataState.loading)
  return {
    notice,
    action: progress.checking ? 'checking' : action,
    stopReason,
    remakePreview,
    setStopReason,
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
  const taskId = options.currentTask?.id ?? ''
  const taskVersion = options.currentTask?.version ?? 0
  const dataState = useGenerationData(options.workspaceId, options.projectId, taskId, taskVersion)
  const controller = useGenerationActions(options, dataState, taskId)
  return {
    data: dataState.data?.taskId === taskId ? dataState.data : null,
    loading: dataState.loading,
    error: dataState.error,
    reload: dataState.reload,
    ...controller,
  }
}
