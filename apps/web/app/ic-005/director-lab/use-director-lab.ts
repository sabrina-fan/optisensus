'use client'

import { useMemo, useState } from 'react'
import { captureBlockReason, type RuntimeTable } from './capture.ts'
import { projectOf } from './document.ts'
import type { DirectorProject, LabDocument } from './model.ts'
import { useAssetRuntime } from './use-asset-runtime.ts'
import { useCaptureAction, type CaptureState } from './use-capture-action.ts'
import {
  useFixtureLoadActions,
  useLocalImportAction,
  useModelLoadState,
  type LoadStatus,
} from './use-model-load-actions.ts'
import type { PersistentDocument } from './use-persistent-document.ts'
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
  captureState: CaptureState
  capturing: boolean
  captureBlockedReason: string | null
  actions: ControllerActions
}

function assetsLoading(project: DirectorProject, runtime: RuntimeTable): boolean {
  return project.assets.some((asset) => {
    const state = runtime[asset.id]
    return state === undefined || state.status === 'loading'
  })
}

export function useDirectorLab(persistent: PersistentDocument, endpoint: string): DirectorLabController {
  const { document, documentRef, commitDocument, hydrated, restored, storageWarning } = persistent
  const project = useMemo(() => projectOf(document), [document])
  const assetRuntime = useAssetRuntime(project, endpoint)
  const runtime = assetRuntime.runtime
  const [actionError, setActionError] = useState<string | null>(null)
  const [stageOpen, setStageOpen] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>('camera')
  const projectActions = useProjectActions({ documentRef, commitDocument, setActionError })
  const load = useModelLoadState()
  const fixtureActions = useFixtureLoadActions({ persistent, bindAsset: assetRuntime.markReady, load })
  const localActions = useLocalImportAction({ persistent, runtime, bindAsset: assetRuntime.markReady, load })
  const captureAction = useCaptureAction({ persistent, project, runtime, loadFailure: load.loadFailure })
  const [renderError, setRenderError] = useState<string | null>(null)
  const captureBlockedReason =
    renderError ?? (load.loading ? '正在载入模型' : captureBlockReason(project, runtime, load.loadFailure))
  const stageReady = hydrated && !assetsLoading(project, runtime)
  const actions: ControllerActions = {
    retryActor: assetRuntime.retry,
    ...projectActions,
    ...fixtureActions,
    ...localActions,
    clearLoadError: load.clearError,
    capture: captureAction.capture,
  }
  return {
    document,
    project,
    runtime,
    hydrated,
    restored,
    storageWarning,
    stageReady,
    setRenderError,
    actionError,
    stageOpen,
    viewMode,
    openStage: () => setStageOpen(true),
    closeStage: () => setStageOpen(false),
    setViewMode,
    loadStatus: load.loadStatus,
    loadFailure: load.loadFailure,
    loading: load.loading,
    captureState: captureAction.captureState,
    capturing: captureAction.capturing,
    captureBlockedReason,
    actions,
  }
}
