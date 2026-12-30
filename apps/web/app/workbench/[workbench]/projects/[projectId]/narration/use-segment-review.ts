import { useCurrentTail } from './use-current-tail.ts'
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { fetchModelCapabilities, modelSettingsBase } from '../../../../../../lib/model-settings-client.ts'
import { fetchSegmentReviews, reviewErrorInfo } from '../../../../../../lib/jm-review-client.ts'
import type { JmSegmentReviewsState } from '../../../../../../lib/jm-review-types.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { useLatestRequest } from './use-latest-request.ts'
import { useAuthoringScope } from './use-authoring-scope.ts'
import type { AuthoringScope, AuthoringTarget } from './authoring-scope.ts'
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

function segmentReviewContext(options: HookOptions) {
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

function useSegmentReviewData(workspaceId: string, projectId: string, taskId: string, taskVersion: number) {
  const [data, setData] = useState<JmSegmentReviewsState | null>(null)
  const [loaded, setLoaded] = useState<{ taskVersion: number; reloadToken: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const requests = useLatestRequest()
  useEffect(() => {
    if (taskId.length === 0) {
      requests.invalidate()
      setData(null)
      setError(null)
      setLoaded(null)
      return
    }
    const ticket = requests.begin()
    setError(null)
    fetchSegmentReviews(workspaceId, projectId, taskId)
      .then((loaded) => {
        if (requests.isCurrent(ticket)) setData(loaded)
      })
      .catch((cause: unknown) => {
        if (requests.isCurrent(ticket)) setError(reviewErrorInfo(cause).message)
      })
      .finally(() => {
        if (requests.isCurrent(ticket)) setLoaded({ taskVersion, reloadToken })
      })
    return () => {
      requests.invalidate()
    }
  }, [workspaceId, projectId, taskId, taskVersion, reloadToken, requests])
  return {
    data,
    setData,
    loading: taskId.length > 0 && (loaded?.taskVersion !== taskVersion || loaded.reloadToken !== reloadToken),
    error,
    reload: () => setReloadToken((value) => value + 1),
  }
}

function matchesTranscription(
  profile: NonNullable<SegmentReviewModels['transcribe']>,
  key: string | undefined,
) {
  if (key === undefined) return profile.available
  return (
    profile.profileKey === key &&
    profile.purpose === 'speech.transcribe' &&
    profile.provider === 'bailian' &&
    profile.capabilities.includes('audio.transcribe') &&
    profile.available &&
    profile.authorization.authorized &&
    profile.authorization.state === 'active'
  )
}

function useSegmentReviewModels(
  workspaceId: string,
  policy: JmSegmentReviewsState['policy'] | null,
): SegmentReviewModels {
  const key = policy?.fileAsrProfileKey
  const [loaded, setLoaded] = useState<
    (SegmentReviewModels & { policy: JmSegmentReviewsState['policy'] }) | null
  >(null)
  const requests = useLatestRequest()
  useEffect(() => {
    if (!policy) {
      requests.invalidate()
      setLoaded(null)
      return
    }
    const ticket = requests.begin()
    const base = modelSettingsBase(workspaceId, 'jm')
    Promise.all([
      fetchModelCapabilities(base, 'speech.transcribe'),
      key === undefined ? fetchModelCapabilities(base, 'speech.analyze') : [],
    ])
      .then(([transcribeProfiles, analysisProfiles]) => {
        if (!requests.isCurrent(ticket)) return
        setLoaded({
          policy,
          transcribe: transcribeProfiles.find((profile) => matchesTranscription(profile, key)) ?? null,
          analysis: analysisProfiles.find((profile) => profile.available) ?? null,
          loading: false,
          error: null,
        })
      })
      .catch((cause: unknown) => {
        if (!requests.isCurrent(ticket)) return
        setLoaded({
          policy,
          transcribe: null,
          analysis: null,
          loading: false,
          error: cause instanceof Error ? cause.message : '语音模型能力加载失败',
        })
      })
    return () => {
      requests.invalidate()
    }
  }, [workspaceId, policy, key, requests])
  const models = loaded?.policy === policy ? loaded : { ...EMPTY_MODELS, loading: true }
  return key === undefined ? models : { ...models, fileAsrProfileKey: key }
}

function useSegmentReviewController(input: {
  options: HookOptions
  context: ReturnType<typeof segmentReviewContext>
  scope: AuthoringScope
  dataState: {
    data: JmSegmentReviewsState | null
    setData: Dispatch<SetStateAction<JmSegmentReviewsState | null>>
  }
  models: SegmentReviewModels
}) {
  const { options, context, scope, dataState, models } = input
  const { taskId, roundKey } = context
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
    setAction(null)
    setUpload(null)
    setNotice(null)
    setConfirmFor(null)
    setPreview(null)
  }, [roundKey, taskId])
  const runtime: SegmentReviewRuntime = {
    workspaceId: options.workspaceId,
    projectId: options.projectId,
    taskId,
    scope,
    canWrite: options.canWrite,
    busy: options.busy,
    data: dataState.data?.taskId === taskId ? dataState.data : null,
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

function segmentReviewActions(
  runtime: SegmentReviewRuntime,
  confirmFor: SegmentConfirmation | null,
  setConfirmFor: Dispatch<SetStateAction<SegmentConfirmation | null>>,
) {
  return {
    openConfirm: (index: number) => openConfirmAction(runtime, index),
    cancelConfirm: () => setConfirmFor(null),
    review: (index: number) => {
      void runReviewAction(runtime, index)
    },
    confirm: (index: number) => {
      const target = confirmFor
      if (target?.index === index) void runConfirmAction(runtime, target)
    },
    uploadClip: (index: number, file: File) => {
      void runUploadAction(runtime, index, file)
    },
    restore: (index: number, versionId: string) => {
      void runRestoreAction(runtime, index, versionId)
    },
    previewVersion: (index: number, versionId?: string) => {
      void runPreviewAction(runtime, index, versionId)
    },
  }
}

export function useSegmentReview(options: HookOptions): SegmentReviewState {
  const context = segmentReviewContext(options)
  const { taskId, taskVersion } = context
  const scope = useAuthoringScope(context.scopeTarget)
  const dataState = useSegmentReviewData(options.workspaceId, options.projectId, taskId, taskVersion)
  const policy =
    options.canWrite && !dataState.loading && !dataState.error && dataState.data?.taskId === taskId
      ? dataState.data.policy
      : null
  const models = useSegmentReviewModels(options.workspaceId, policy)
  const controller = useSegmentReviewController({ options, context, scope, dataState, models })
  const runtime = controller.runtime
  const bindTail = useCurrentTail(runtime, options.currentTask)
  return {
    bindTail: dataState.error ? null : bindTail,
    data: dataState.data?.taskId === taskId ? dataState.data : null,
    loading: dataState.loading,
    error: dataState.error,
    reload: dataState.reload,
    notice: controller.notice,
    action: controller.action,
    upload: controller.upload,
    models,
    preview: controller.preview,
    confirmFor: controller.confirmFor,
    ...segmentReviewActions(runtime, controller.confirmFor, controller.setConfirmFor),
  }
}
