'use client'

import { sampleMotion } from './motion.ts'
import { useMotion } from './use-motion.ts'
import { useMemo, useState } from 'react'
import { captureBlockReason, type RuntimeTable } from './capture.ts'
import { projectOf } from './document.ts'
import type { DirectorProject, LabDocument } from './model.ts'
import { useAssetRuntime } from './use-asset-runtime.ts'
import type { CaptureState } from './use-shot-tray.ts'
import { useCaptureAction } from './use-capture-action.ts'
import {
  useFixtureLoadActions,
  useLocalImportAction,
  useModelLoadState,
  type LoadStatus,
} from './use-model-load-actions.ts'
import type { PersistentDocument } from './use-persistent-document.ts'
import { usePanoramaState, type PanoramaState } from './use-panorama-state.ts'
import type { PanoramaSourceContext } from './panorama-source.ts'
import { useProjectActions, type ProjectActions } from './use-project-actions.ts'

type ViewMode = 'camera' | 'director'

export type ControllerActions = ProjectActions & {
  retryActor: () => void
  loadProp: () => Promise<void>
  loadBroken: () => Promise<void>
  importLocalFile: (file: File[]) => Promise<void>
  clearLoadError: () => void
  capture: (mode?: 'current' | 'batch' | 'save') => Promise<void>
}

export type DirectorLabController = {
  motion: ReturnType<typeof useMotion>
  document: LabDocument
  project: DirectorProject
  runtime: RuntimeTable
  hydrated: boolean
  restored: boolean
  storageWarning: string | null
  setRenderError: (message: string | null) => void
  stageReady: boolean
  actionError: string | null
  stageOpen: boolean
  viewMode: ViewMode
  openStage: () => void
  closeStage: () => void
  setViewMode: (mode: ViewMode) => void
  loadStatus: LoadStatus
  loadFailure: string | null
  loading: boolean
  video: ReturnType<typeof useCaptureAction>['video']
  tray: ReturnType<typeof useCaptureAction>['tray']
  captureState: CaptureState
  capturing: boolean
  captureBlockedReason: string | null
  actions: ControllerActions
  panorama: PanoramaState
}

function assetsLoading(project: DirectorProject, runtime: RuntimeTable): boolean {
  return project.assets.some((asset) => {
    const state = runtime[asset.id]
    return state === undefined || state.status === 'loading'
  })
}

function blockedPanorama(panorama: PanoramaState) {
  return panorama.status === 'error'
    ? panorama.message
    : panorama.status === 'loading'
      ? '正在载入全景背景'
      : null
}

export function useDirectorLab(
  persistent: PersistentDocument,
  endpoint: string,
  sourceContext?: PanoramaSourceContext,
): DirectorLabController {
  const { document, hydrated, restored, storageWarning } = persistent
  const base = useMemo(() => projectOf(document), [document])
  const motion = useMotion(base)
  const project = useMemo(() => sampleMotion(base, motion.frame), [base, motion.frame])
  const stage = useStageActions(persistent, project, motion, endpoint, sourceContext)
  const { runtime, load, captureAction, panorama } = stage
  const [stageOpen, setStageOpen] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>('camera')
  const [renderError, setRenderError] = useState<string | null>(null)
  const panoramaBlock = blockedPanorama(panorama)
  const loading = load.loading || panorama.status === 'loading'
  const captureBlockedReason =
    renderError ??
    panoramaBlock ??
    (load.loading ? '正在载入模型' : captureBlockReason(project, runtime, load.loadFailure))
  const stageReady = hydrated && !assetsLoading(project, runtime) && panorama.status !== 'loading'
  return {
    document,
    motion,
    project,
    runtime,
    hydrated,
    restored,
    storageWarning,
    stageReady,
    setRenderError,
    actionError: stage.actionError,
    stageOpen,
    viewMode,
    openStage: () => setStageOpen(true),
    closeStage: () => {
      motion.pause()
      setStageOpen(false)
    },
    setViewMode,
    loadStatus: load.loadStatus,
    loadFailure: load.loadFailure,
    loading,
    panorama,
    video: captureAction.video,
    tray: captureAction.tray,
    captureState: captureAction.captureState,
    capturing: captureAction.capturing,
    captureBlockedReason,
    actions: {
      retryActor: stage.assetRuntime.retry,
      ...stage.projectActions,
      ...stage.fixtureActions,
      ...stage.localActions,
      clearLoadError: load.clearError,
      capture: captureAction.capture,
    },
  }
}

function useStageActions(
  persistent: PersistentDocument,
  project: DirectorProject,
  motion: ReturnType<typeof useMotion>,
  endpoint: string,
  sourceContext?: PanoramaSourceContext,
) {
  const { documentRef, commitDocument } = persistent
  const assetRuntime = useAssetRuntime(project, endpoint, persistent.document, sourceContext)
  const runtime = assetRuntime.runtime
  const [actionError, setActionError] = useState<string | null>(null)
  const projectActions = useProjectActions({
    motion,
    documentRef,
    commitDocument,
    setActionError,
    sourceContext,
  })
  const load = useModelLoadState()
  const fixtureActions = useFixtureLoadActions({ persistent, bindAsset: assetRuntime.markReady, load })
  const localActions = useLocalImportAction({ persistent, runtime, bindAsset: assetRuntime.markReady, load })
  const loadFailure = load.loadFailure
  const { preview: panorama, readPanorama } = usePanoramaState(persistent.document, project, sourceContext)
  const captureAction = useCaptureAction({
    readPanorama,
    frame: project.timeline ? motion.frame : undefined,
    persistent,
    project,
    runtime,
    loadFailure,
    sourceContext,
  })
  return {
    runtime,
    projectActions,
    assetRuntime,
    load,
    fixtureActions,
    localActions,
    panorama,
    captureAction,
    actionError,
  }
}
