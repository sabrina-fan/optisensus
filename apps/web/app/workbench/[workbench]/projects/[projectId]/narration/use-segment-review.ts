import { useCurrentTail } from './use-current-tail.ts'
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { fetchModelCapabilities, modelSettingsBase } from '../../../../../../lib/model-settings-client.ts'
import { fetchSegmentReviews, reviewErrorInfo } from '../../../../../../lib/jm-review-client.ts'
import type { JmSegmentReviewsState } from '../../../../../../lib/jm-review-types.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import {
  openConfirmAction,
  runConfirmAction,
  runPreviewAction,
  runRestoreAction,
  runReviewAction,
  runUploadAction,
  type SegmentConfirmation,
  type SegmentPreview,
  type SegmentReviewModels,
  type SegmentReviewNotice,
  type SegmentReviewRuntime,
  type SegmentUploadProgress,
} from './segment-review-actions.ts'

export type { SegmentReviewModels, SegmentReviewNotice } from './segment-review-actions.ts'

export type SegmentReviewState = {
  data: JmSegmentReviewsState | null
  loading: boolean
  error: string | null
  reload: () => void
  notice: SegmentReviewNotice | null
  action: string | null
  upload: SegmentUploadProgress | null
  models: SegmentReviewModels
  preview: SegmentPreview | null
  confirmFor: SegmentConfirmation | null
  bindTail: (() => Promise<void>) | null
  openConfirm: (index: number) => void
  cancelConfirm: () => void
  review: (index: number) => void
  confirm: (index: number) => void
  uploadClip: (index: number, file: File) => void
  restore: (index: number, versionId: string) => void
  previewVersion: (index: number, versionId?: string) => void
}

type HookOptions = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  busy: boolean
  onChanged: () => Promise<void> | void
}

const EMPTY_MODELS: SegmentReviewModels = {
  transcribe: null,
  analysis: null,
  loading: false,
  error: null,
}

function useSegmentReviewData(workspaceId: string, projectId: string, taskId: string, taskVersion: number) {
  const [data, setData] = useState<JmSegmentReviewsState | null>(null)
  const [loaded, setLoaded] = useState<{ taskVersion: number; reloadToken: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  useEffect(() => {
    if (taskId.length === 0) {
      setData(null)
      setError(null)
      setLoaded(null)
      return
    }
    let active = true
    setError(null)
    fetchSegmentReviews(workspaceId, projectId, taskId)
      .then((loaded) => {
        if (active) setData(loaded)
      })
      .catch((cause: unknown) => {
        if (active) setError(reviewErrorInfo(cause).message)
      })
      .finally(() => {
        if (active) setLoaded({ taskVersion, reloadToken })
      })
    return () => {
      active = false
    }
  }, [workspaceId, projectId, taskId, taskVersion, reloadToken])
  return {
    data,
    setData,
    loading: taskId.length > 0 && (loaded?.taskVersion !== taskVersion || loaded.reloadToken !== reloadToken),
    error,
    reload: () => setReloadToken((value) => value + 1),
  }
}

function useSegmentReviewModels(workspaceId: string, canWrite: boolean, taskId: string): SegmentReviewModels {
  const [models, setModels] = useState<SegmentReviewModels>(EMPTY_MODELS)
  useEffect(() => {
    if (!canWrite || taskId.length === 0) {
      setModels(EMPTY_MODELS)
      return
    }
    let active = true
    setModels((current) => ({ ...current, loading: true, error: null }))
    const base = modelSettingsBase(workspaceId, 'jm')
    Promise.all([
      fetchModelCapabilities(base, 'speech.transcribe'),
      fetchModelCapabilities(base, 'speech.analyze'),
    ])
      .then(([transcribeProfiles, analysisProfiles]) => {
        if (!active) return
        setModels({
          transcribe: transcribeProfiles.find((profile) => profile.available) ?? null,
          analysis: analysisProfiles.find((profile) => profile.available) ?? null,
          loading: false,
          error: null,
        })
      })
      .catch((cause: unknown) => {
        if (!active) return
        setModels({
          transcribe: null,
          analysis: null,
          loading: false,
          error: cause instanceof Error ? cause.message : '语音模型能力加载失败',
        })
      })
    return () => {
      active = false
    }
  }, [workspaceId, canWrite, taskId])
  return models
}

function useSegmentReviewController(
  options: HookOptions,
  taskId: string,
  dataState: {
    data: JmSegmentReviewsState | null
    setData: Dispatch<SetStateAction<JmSegmentReviewsState | null>>
  },
  models: SegmentReviewModels,
) {
  const [notice, setNotice] = useState<SegmentReviewNotice | null>(null)
  const [action, setAction] = useState<string | null>(null)
  const [upload, setUpload] = useState<SegmentUploadProgress | null>(null)
  const [preview, setPreview] = useState<SegmentPreview | null>(null)
  const [confirmFor, setConfirmFor] = useState<SegmentConfirmation | null>(null)
  useEffect(() => {
    if (
      confirmFor &&
      (!options.canWrite ||
        dataState.data?.segments[confirmFor.index]?.activeVersionId !== confirmFor.versionId)
    ) {
      setConfirmFor(null)
    }
  }, [options.canWrite, dataState.data, confirmFor])
  useEffect(() => {
    if (taskId.length === 0) {
      setNotice(null)
      setConfirmFor(null)
      setPreview(null)
    }
  }, [taskId])
  const runtime: SegmentReviewRuntime = {
    workspaceId: options.workspaceId,
    projectId: options.projectId,
    taskId,
    canWrite: options.canWrite,
    busy: options.busy,
    data: dataState.data,
    models,
    action,
    upload,
    onChanged: options.onChanged,
    setData: dataState.setData,
    setAction,
    setNotice,
    setUpload,
    setConfirmFor,
    setPreview,
  }
  return { runtime, notice, action, upload, preview, confirmFor, setConfirmFor }
}

export function useSegmentReview(options: HookOptions): SegmentReviewState {
  const taskId = options.currentTask?.id ?? ''
  const taskVersion = options.currentTask?.version ?? 0
  const dataState = useSegmentReviewData(options.workspaceId, options.projectId, taskId, taskVersion)
  const models = useSegmentReviewModels(options.workspaceId, options.canWrite, taskId)
  const controller = useSegmentReviewController(options, taskId, dataState, models)
  const runtime = controller.runtime
  const submitting = useRef(false)
  const bindTail = useCurrentTail(runtime, options.currentTask)
  return {
    bindTail: dataState.error ? null : bindTail,
    data: dataState.data,
    loading: dataState.loading,
    error: dataState.error,
    reload: dataState.reload,
    notice: controller.notice,
    action: controller.action,
    upload: controller.upload,
    models,
    preview: controller.preview,
    confirmFor: controller.confirmFor,
    openConfirm: (index) => openConfirmAction(runtime, index),
    cancelConfirm: () => controller.setConfirmFor(null),
    review: (index) => {
      if (submitting.current) return
      submitting.current = true
      void runReviewAction(runtime, index).finally(() => {
        submitting.current = false
      })
    },
    confirm: (index) => {
      const target = controller.confirmFor
      if (target?.index === index) void runConfirmAction(runtime, target)
    },
    uploadClip: (index, file) => {
      void runUploadAction(runtime, index, file)
    },
    restore: (index, versionId) => {
      void runRestoreAction(runtime, index, versionId)
    },
    previewVersion: (index, versionId) => {
      void runPreviewAction(runtime, index, versionId)
    },
  }
}
