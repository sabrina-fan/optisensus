'use client'

import { cameraRow, fixedCamera } from './tour-camera.ts'
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { runAuthoringTask, type AuthoringScope } from './authoring-scope.ts'
import { useLatestRequest } from './use-latest-request.ts'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import {
  optimizeTourAndReadBack,
  saveTourAndReadBack,
  tourSuccessNotice,
} from '../../../../../../lib/narration-tour-actions.ts'
import { fetchTourCatalog, fetchTourDetail } from '../../../../../../lib/narration-tour-client.ts'
import {
  TOUR_LOCKED_MESSAGE,
  TOUR_NO_PENDING_MESSAGE,
  latestOperation,
  planRowsForTheme,
  planRowsFromDetail,
  setTourPlanField,
  type TourPlanField,
  type TourPlanRow,
} from '../../../../../../lib/narration-tour-form.ts'
import type {
  JmTourDetail,
  TourCatalog,
  TourPacingSummary,
} from '../../../../../../lib/narration-tour-types.ts'
import type { JmTask, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import type { NarrationForm } from '../../../../../../lib/narration-form.ts'

type TourLastResult = {
  kind: string
  updated: number[]
  unchanged: number[]
  pacing: TourPacingSummary | null
}

export type TourEditorState = {
  settings: NarrationForm['tourSettings']
  catalog: TourCatalog | null
  catalogError: string | null
  detail: JmTourDetail | null
  detailLoading: boolean
  detailError: string | null
  planRows: TourPlanRow[]
  lastResult: TourLastResult | null
  setPlanField: (index: number, field: TourPlanField, value: string) => void
  acceptSavedPlan: (task: JmTask, tour: JmTourDetail) => void
  savePlan: () => void
  optimize: () => void
}

export type TourStateOptions = {
  authoring: AuthoringScope
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  form: NarrationForm
  canWrite: boolean
  busy: boolean
  setForm: Dispatch<SetStateAction<NarrationForm>>
  setCurrentTask: (task: JmTask | null) => void
  setBusy: (busy: boolean) => void
  setNotice: (notice: NarrationNotice | null) => void
  reloadTasks: () => Promise<void>
}

function resultFromDetail(detail: JmTourDetail): TourLastResult | null {
  const op = latestOperation(detail)
  if (!op) return null
  return {
    kind: op.kind,
    updated: op.updated_segments,
    unchanged: op.unchanged_segments,
    pacing: null,
  }
}

function useTourCatalog(
  requested: boolean,
  workspaceId: string,
  projectId: string,
): {
  catalog: TourCatalog | null
  catalogError: string | null
} {
  const [catalog, setCatalog] = useState<TourCatalog | null>(null)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const needed = requested && !catalog
  const requests = useLatestRequest()
  useEffect(() => {
    if (!needed) return
    setCatalogError(null)
    const ticket = requests.begin()
    fetchTourCatalog(workspaceId, projectId)
      .then((value) => {
        if (requests.isCurrent(ticket)) setCatalog(value)
      })
      .catch((error: unknown) => {
        if (requests.isCurrent(ticket)) setCatalogError(errorMessageOf(error))
      })
    return () => {
      requests.invalidate()
    }
  }, [needed, workspaceId, projectId, requests])
  return { catalog, catalogError }
}

type DetailState = {
  detail: JmTourDetail | null
  setDetail: (detail: JmTourDetail | null) => void
  planRows: TourPlanRow[]
  setPlanRows: Dispatch<SetStateAction<TourPlanRow[]>>
  lastResult: TourLastResult | null
  setLastResult: (result: TourLastResult | null) => void
  loadedKey: string | null
  setLoadedKey: (key: string | null) => void
  loading: boolean
  error: string | null
}

type LoadedTourSetters = Pick<DetailState, 'setDetail' | 'setPlanRows' | 'setLastResult' | 'setLoadedKey'>

function applyLoadedTour(setters: LoadedTourSetters, tour: JmTourDetail, key: string): void {
  setters.setDetail(tour)
  setters.setPlanRows(planRowsFromDetail(tour))
  setters.setLastResult(resultFromDetail(tour))
  setters.setLoadedKey(key)
}

function tourDetailTarget(currentTask: JmTask | null) {
  return {
    taskId: currentTask?.id ?? null,
    version: currentTask?.version ?? 0,
    kind: currentTask?.kind ?? '',
  }
}

function useTourDetail(workspaceId: string, projectId: string, currentTask: JmTask | null): DetailState {
  const [detail, setDetail] = useState<JmTourDetail | null>(null)
  const [planRows, setPlanRows] = useState<TourPlanRow[]>([])
  const [lastResult, setLastResult] = useState<TourLastResult | null>(null)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requests = useLatestRequest()
  const { taskId, version, kind } = tourDetailTarget(currentTask)
  useEffect(() => {
    if (!taskId || kind !== 'tour') {
      setDetail(null)
      setPlanRows([])
      setLastResult(null)
      setLoadedKey(null)
      setError(null)
      setLoading(false)
      return
    }
    const key = `${taskId}:${version}`
    if (loadedKey === key) {
      return
    }
    const ticket = requests.begin()
    setLoading(true)
    setError(null)
    fetchTourDetail(workspaceId, projectId, taskId)
      .then((result) => {
        if (!requests.isCurrent(ticket)) return
        setDetail(result.tour)
        setPlanRows(planRowsFromDetail(result.tour))
        setLastResult(resultFromDetail(result.tour))
        setLoadedKey(key)
      })
      .catch((caught: unknown) => {
        if (requests.isCurrent(ticket)) setError(errorMessageOf(caught))
      })
      .finally(() => {
        if (requests.isCurrent(ticket)) setLoading(false)
      })
    return () => {
      requests.invalidate()
    }
  }, [workspaceId, projectId, taskId, version, kind, loadedKey, requests])
  return {
    detail,
    setDetail,
    planRows,
    setPlanRows,
    lastResult,
    setLastResult,
    loadedKey,
    setLoadedKey,
    loading,
    error,
  }
}

function syncTourForm(previous: NarrationForm, task: JmTask): NarrationForm {
  return {
    ...previous,
    kind: task.kind === 'tour' ? 'tour' : 'narration',
    tourSettings: task.tour_settings ?? previous.tourSettings,
  }
}

function useThemePlanSync(
  form: NarrationForm,
  detail: JmTourDetail | null,
  catalog: TourCatalog | null,
  setPlanRows: DetailState['setPlanRows'],
): void {
  useEffect(() => {
    if (!detail || form.tourSettings.route !== 'theme') return
    const theme = form.tourSettings.theme
    setPlanRows((previous) =>
      previous.every((row) => row.theme === theme) ? previous : planRowsForTheme(previous, theme, catalog),
    )
  }, [form.tourSettings.theme, form.tourSettings.route, detail, catalog, setPlanRows])
}

type TourActionRunner = {
  options: TourStateOptions
  state: DetailState
  kind: 'save_plan' | 'optimize_pending'
  action: (task: JmTask) => Promise<Awaited<ReturnType<typeof saveTourAndReadBack>>>
}

function writeResultOf(
  kind: TourActionRunner['kind'],
  result: Awaited<ReturnType<typeof saveTourAndReadBack>>,
): TourLastResult {
  return {
    kind,
    updated: result.updatedSegments,
    unchanged: result.unchangedSegments,
    pacing: result.pacing,
  }
}

async function runTourAction({ options, state, kind, action }: TourActionRunner): Promise<void> {
  const task = options.currentTask
  if (!task || !options.canWrite || options.busy) return
  await runAuthoringTask({
    scope: options.authoring,
    key: `tour-${kind}`,
    exclusive: true,
    start: () => {
      options.setNotice(null)
      options.setBusy(true)
    },
    work: () => action(task),
    success: async (result, lease) => {
      state.setDetail(result.tour)
      state.setPlanRows(planRowsFromDetail(result.tour))
      state.setLastResult(writeResultOf(kind, result))
      state.setLoadedKey(`${result.task.id}:${result.task.version}`)
      options.setForm((previous) => syncTourForm(previous, result.task))
      options.setCurrentTask(result.task)
      await options.reloadTasks().catch(() => undefined)
      if (!options.authoring.isActive(lease)) return
      options.setNotice({ tone: 'ok', text: tourSuccessNotice(kind, result) })
    },
    failure: (error) => options.setNotice({ tone: 'error', text: errorMessageOf(error) }),
    finish: () => options.setBusy(false),
  })
}

type PlanGuard = { state: 'silent' } | { state: 'error'; message: string } | { state: 'ok'; task: JmTask }

function savePlanGuard(
  currentTask: JmTask | null,
  canWrite: boolean,
  busy: boolean,
  detail: JmTourDetail | null,
  planRows: TourPlanRow[],
): PlanGuard {
  if (!canWrite || !currentTask || busy || !detail) return { state: 'silent' }
  if (detail.locked) return { state: 'error', message: TOUR_LOCKED_MESSAGE }
  if (planRows.length !== detail.segment_count) {
    return { state: 'error', message: '分镜数量与分段不一致' }
  }
  return { state: 'ok', task: currentTask }
}

function optimizeGuard(
  currentTask: JmTask | null,
  canWrite: boolean,
  busy: boolean,
  detail: JmTourDetail | null,
): PlanGuard {
  if (!canWrite || !currentTask || busy || !detail) return { state: 'silent' }
  if (detail.pending_segments.length === 0) {
    return { state: 'error', message: TOUR_NO_PENDING_MESSAGE }
  }
  return { state: 'ok', task: currentTask }
}

function editPlan(setRows: DetailState['setPlanRows']): TourEditorState['setPlanField'] {
  return (index, field, value) => {
    setRows((previous) => {
      const next = setTourPlanField(previous, index, field, value)
      const row = next[index]
      if (row && (field === 'area' || field === 'camera'))
        next[index] = cameraRow(row, fixedCamera(row.area) ?? row.camera)
      return next
    })
  }
}

export function useTourState(options: TourStateOptions): TourEditorState {
  const { workspaceId, projectId, currentTask, form, canWrite, busy } = options
  const { catalog, catalogError } = useTourCatalog(form.kind === 'tour', workspaceId, projectId)
  const state = useTourDetail(workspaceId, projectId, currentTask)
  const { detail, planRows, setPlanRows } = state

  useThemePlanSync(form, detail, catalog, setPlanRows)

  function runAction(
    kind: 'save_plan' | 'optimize_pending',
    action: (task: JmTask) => Promise<Awaited<ReturnType<typeof saveTourAndReadBack>>>,
  ): void {
    void runTourAction({ options, state, kind, action })
  }

  function savePlan(): void {
    const guard = savePlanGuard(currentTask, canWrite, busy, detail, planRows)
    if (guard.state === 'error') {
      options.setNotice({ tone: 'error', text: guard.message })
      return
    }
    if (guard.state !== 'ok') return
    runAction('save_plan', (task) =>
      saveTourAndReadBack(workspaceId, projectId, task.id, {
        expectedVersion: task.version,
        tour_settings: form.tourSettings,
        plan: planRows,
      }),
    )
  }

  function optimize(): void {
    const guard = optimizeGuard(currentTask, canWrite, busy, detail)
    if (guard.state === 'error') {
      options.setNotice({ tone: 'error', text: guard.message })
      return
    }
    if (guard.state !== 'ok') return
    runAction('optimize_pending', (task) =>
      optimizeTourAndReadBack(workspaceId, projectId, task.id, task.version),
    )
  }

  return {
    settings: form.tourSettings,
    catalog,
    catalogError,
    detail,
    detailLoading: state.loading,
    detailError: state.error,
    planRows,
    lastResult: state.lastResult,
    setPlanField: editPlan(setPlanRows),
    acceptSavedPlan: (task, tour) => applyLoadedTour(state, tour, `${task.id}:${task.version}`),
    savePlan,
    optimize,
  }
}
