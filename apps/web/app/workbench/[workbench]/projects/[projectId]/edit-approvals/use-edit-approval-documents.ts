'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  editApprovalErrorText,
  fetchEditApprovalDetail,
  fetchEditApprovalFlows,
  removeEditTask,
  fetchEditApprovalOptions,
} from '../../../../../../lib/edit-approval-client.ts'
import { editApprovalSummaryOf } from '../../../../../../lib/edit-approval-model.ts'
import type {
  EditApprovalDetail,
  EditApprovalOptions,
  EditApprovalSummary,
  EditResumeSummary,
} from '../../../../../../lib/edit-approval-types.ts'
import type { EditApprovalRequestControl } from './edit-approval-request-control.ts'

export type EditApprovalDocuments = {
  options: EditApprovalOptions | null
  flows: EditApprovalSummary[]
  selectedId: string | null
  detail: EditApprovalDetail | null
  resume: EditResumeSummary | null
  loading: boolean
  detailLoading: boolean
  busy: string | null
  loadError: string | null
  error: string | null
  notice: string | null
  setBusy: Dispatch<SetStateAction<string | null>>
  setError: Dispatch<SetStateAction<string | null>>
  setNotice: Dispatch<SetStateAction<string | null>>
  setResume: Dispatch<SetStateAction<EditResumeSummary | null>>
  select: (editId: string) => void
  remove: (flow: EditApprovalSummary) => Promise<void>
  refresh: () => void
  applyDetail: (detail: EditApprovalDetail) => void
}

type LoadedWorkspace = {
  options: EditApprovalOptions
  flows: EditApprovalSummary[]
}

type InitialInput = {
  setLoading: (value: boolean) => void
  setOptions: (options: EditApprovalOptions) => void
  setFlows: (flows: EditApprovalSummary[]) => void
  setLoadError: (message: string | null) => void
  loadDetail: (targetBase: string, editId: string) => Promise<void>
}

type RefreshActions = {
  setOptions: (options: EditApprovalOptions) => void
  setFlows: (flows: EditApprovalSummary[]) => void
  setSelectedId: (id: string | null) => void
  setBusy: (busy: string | null) => void
  setError: (message: string | null) => void
  setNotice: (message: string | null) => void
  loadDetail: (targetBase: string, editId: string) => Promise<void>
}

type DocumentState = {
  options: EditApprovalOptions | null
  flows: EditApprovalSummary[]
  selectedId: string | null
  detail: EditApprovalDetail | null
  resume: EditResumeSummary | null
  loading: boolean
  detailLoading: boolean
  busy: string | null
  loadError: string | null
  error: string | null
  notice: string | null
  setOptions: Dispatch<SetStateAction<EditApprovalOptions | null>>
  setFlows: Dispatch<SetStateAction<EditApprovalSummary[]>>
  setSelectedId: Dispatch<SetStateAction<string | null>>
  setDetail: Dispatch<SetStateAction<EditApprovalDetail | null>>
  setResume: Dispatch<SetStateAction<EditResumeSummary | null>>
  setLoading: Dispatch<SetStateAction<boolean>>
  setDetailLoading: Dispatch<SetStateAction<boolean>>
  setBusy: Dispatch<SetStateAction<string | null>>
  setLoadError: Dispatch<SetStateAction<string | null>>
  setError: Dispatch<SetStateAction<string | null>>
  setNotice: Dispatch<SetStateAction<string | null>>
}

async function loadWorkspace(base: string): Promise<LoadedWorkspace> {
  const [options, flows] = await Promise.all([fetchEditApprovalOptions(base), fetchEditApprovalFlows(base)])
  return { options, flows }
}

function useInitialWorkspace(base: string, input: InitialInput): void {
  const { setLoading, setOptions, setFlows, setLoadError, loadDetail } = input
  useEffect(() => {
    let active = true
    setLoading(true)
    void loadWorkspace(base)
      .then((data) => {
        if (!active) return
        setOptions(data.options)
        setFlows(data.flows)
        setLoadError(null)
        setLoading(false)
        const requested = new URLSearchParams(location.search).getAll('editId')
        const target =
          requested.length === 0
            ? data.flows.at(-1)
            : data.flows.find((row) => requested.length === 1 && row.editId === requested[0])
        if (target) void loadDetail(base, target.editId)
        else if (requested.length) setLoadError('此审批流程已不可用，请从列表重新选择。')
      })
      .catch((cause: unknown) => {
        if (!active) return
        setLoadError(editApprovalErrorText(cause, '审批选项与流程列表加载失败'))
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [base, setLoading, setOptions, setFlows, setLoadError, loadDetail])
}

function nextSelectedId(flows: readonly EditApprovalSummary[], selectedId: string | null): string | null {
  const current = flows.find((entry) => entry.editId === selectedId)
  return current?.editId ?? flows.at(-1)?.editId ?? null
}

async function runRefresh(
  base: string,
  selectedId: string | null,
  actions: RefreshActions,
  control: EditApprovalRequestControl,
): Promise<void> {
  const lease = control.beginMutation('refresh')
  if (!lease) return
  actions.setBusy('refresh')
  actions.setError(null)
  actions.setNotice(null)
  try {
    const data = await loadWorkspace(base)
    if (!control.isCurrent(lease)) return
    actions.setOptions(data.options)
    actions.setFlows(data.flows)
    const nextId = nextSelectedId(data.flows, selectedId)
    actions.setSelectedId(nextId)
    if (nextId) await actions.loadDetail(base, nextId)
    actions.setNotice('已刷新审批选项与流程列表。')
  } catch (cause) {
    if (control.isCurrent(lease)) {
      actions.setError(editApprovalErrorText(cause, '审批流程刷新失败'))
    }
  } finally {
    if (control.isCurrent(lease)) {
      actions.setBusy(null)
      control.finishMutation(lease)
    }
  }
}

function selectAfterRemoval(
  state: DocumentState,
  flow: EditApprovalSummary,
  remaining: readonly EditApprovalSummary[],
): string | null {
  if (state.selectedId !== flow.editId) return state.selectedId
  state.setResume(null)
  state.setDetail(null)
  const index = state.flows.findIndex((entry) => entry.editId === flow.editId)
  return remaining[index]?.editId ?? remaining.at(-1)?.editId ?? null
}

async function removeFlow(
  base: string,
  flow: EditApprovalSummary,
  state: DocumentState,
  loadDetail: (targetBase: string, editId: string) => Promise<void>,
  control: EditApprovalRequestControl,
): Promise<void> {
  const lease = control.beginMutation('remove')
  if (!lease) return
  state.setBusy('remove')
  state.setError(null)
  state.setNotice(null)
  try {
    await removeEditTask(base, flow)
    if (!control.isCurrent(lease)) return
    const remaining = state.flows.filter((entry) => entry.editId !== flow.editId)
    const nextId = selectAfterRemoval(state, flow, remaining)
    state.setFlows(remaining)
    if (state.selectedId === flow.editId) {
      state.setSelectedId(nextId)
      if (nextId) await loadDetail(base, nextId)
    }
    state.setNotice('任务已移除，素材和已导出的成片已保留。')
  } catch (cause) {
    if (!control.isCurrent(lease)) return
    throw cause
  } finally {
    if (control.isCurrent(lease)) {
      state.setBusy(null)
      control.finishMutation(lease)
    }
  }
}

function useDocumentState(): DocumentState {
  const [options, setOptions] = useState<EditApprovalOptions | null>(null)
  const [flows, setFlows] = useState<EditApprovalSummary[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<EditApprovalDetail | null>(null)
  const [resume, setResume] = useState<EditResumeSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  return {
    options,
    flows,
    selectedId,
    detail,
    resume,
    loading,
    detailLoading,
    busy,
    loadError,
    error,
    notice,
    setOptions,
    setFlows,
    setSelectedId,
    setDetail,
    setResume,
    setLoading,
    setDetailLoading,
    setBusy,
    setLoadError,
    setError,
    setNotice,
  }
}

function useDetailLoader(state: DocumentState, control: EditApprovalRequestControl) {
  const { setDetail, setSelectedId, setDetailLoading, setError, setResume } = state
  const inFlightRef = useRef<{
    base: string
    editId: string
    token: number
    promise: Promise<void>
  } | null>(null)
  return useCallback(
    async (targetBase: string, editId: string) => {
      const pending = inFlightRef.current
      if (pending?.base === targetBase && pending.editId === editId) return pending.promise
      const token = control.nextDetail()
      setDetailLoading(true)
      setError(null)
      setResume(null)
      const promise = (async () => {
        try {
          const loaded = await fetchEditApprovalDetail(targetBase, editId)
          if (!control.isLatestDetail(token)) return
          setDetail(loaded)
          setSelectedId(loaded.editId)
        } catch (cause) {
          if (!control.isLatestDetail(token)) return
          setError(editApprovalErrorText(cause, '审批流程详情加载失败'))
        } finally {
          if (control.isLatestDetail(token)) setDetailLoading(false)
          if (inFlightRef.current?.token === token) inFlightRef.current = null
        }
      })()
      inFlightRef.current = { base: targetBase, editId, token, promise }
      return promise
    },
    [control, setDetail, setSelectedId, setDetailLoading, setError, setResume],
  )
}

function useApplyDetail(state: DocumentState) {
  const { setDetail, setSelectedId, setFlows } = state
  return useCallback(
    (next: EditApprovalDetail) => {
      setDetail(next)
      setSelectedId(next.editId)
      const summary = editApprovalSummaryOf(next)
      setFlows((current) =>
        current.some((entry) => entry.editId === next.editId)
          ? current.map((entry) => (entry.editId === next.editId ? summary : entry))
          : [...current, summary],
      )
    },
    [setDetail, setSelectedId, setFlows],
  )
}

function useSelectAction(
  base: string,
  state: DocumentState,
  loadDetail: (targetBase: string, editId: string) => Promise<void>,
) {
  const { selectedId, detail, setError, setNotice, setSelectedId, setDetail, setResume } = state
  return useCallback(
    (editId: string) => {
      if (editId === selectedId && detail) return
      setError(null)
      setNotice(null)
      setResume(null)
      setSelectedId(editId)
      setDetail(null)
      void loadDetail(base, editId)
    },
    [base, selectedId, detail, setError, setNotice, setSelectedId, setDetail, setResume, loadDetail],
  )
}

function useRefreshAction(
  base: string,
  state: DocumentState,
  loadDetail: (targetBase: string, editId: string) => Promise<void>,
  control: EditApprovalRequestControl,
) {
  return useCallback(() => {
    void runRefresh(base, state.selectedId, { ...state, loadDetail }, control)
  }, [base, control, state, loadDetail])
}

export function useEditApprovalDocuments(
  base: string,
  control: EditApprovalRequestControl,
): EditApprovalDocuments {
  const state = useDocumentState()
  const loadDetail = useDetailLoader(state, control)
  const applyDetail = useApplyDetail(state)
  useInitialWorkspace(base, {
    setLoading: state.setLoading,
    setOptions: state.setOptions,
    setFlows: state.setFlows,
    setLoadError: state.setLoadError,
    loadDetail,
  })
  const select = useSelectAction(base, state, loadDetail)
  const refresh = useRefreshAction(base, state, loadDetail, control)
  return {
    options: state.options,
    flows: state.flows,
    selectedId: state.selectedId,
    detail: state.detail,
    resume: state.resume,
    loading: state.loading,
    detailLoading: state.detailLoading,
    busy: state.busy,
    loadError: state.loadError,
    error: state.error,
    notice: state.notice,
    setBusy: state.setBusy,
    setError: state.setError,
    setNotice: state.setNotice,
    setResume: state.setResume,
    select(id) {
      state.setLoadError(null)
      select(id)
    },
    remove: (flow) => removeFlow(base, flow, state, loadDetail, control),
    refresh,
    applyDetail,
  }
}
