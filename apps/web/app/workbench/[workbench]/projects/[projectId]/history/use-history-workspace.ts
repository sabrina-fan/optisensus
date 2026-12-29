'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  fetchProjectHistoryDetail,
  fetchProjectHistoryList,
  historyErrorText,
} from '../../../../../../lib/project-history-client.ts'
import { useHistoryActionGate } from './history-action-gate.ts'
import { initialQuery, type HistoryQuery, type HistoryState } from './history-workspace-state.ts'
import {
  useHistoryAccess,
  useHistoryRecycle,
  useHistoryReferences,
  useHistoryRestore,
} from './history-mutations.ts'

const PAGE_SIZE = 20

function useHistoryAccessCache() {
  const [accessByHistory, setAccessByHistory] = useState<HistoryState['accessByHistory']>({})
  useEffect(() => {
    const deadlines = Object.values(accessByHistory)
      .map((grant) => (grant ? Date.parse(grant.expiresAt) : NaN))
      .filter(Number.isFinite)
    if (!deadlines.length) return
    const next = Math.min(...deadlines)
    const timeout = window.setTimeout(
      () => {
        const now = Date.now()
        setAccessByHistory((current) =>
          Object.fromEntries(
            Object.entries(current).filter(([, grant]) => grant && Date.parse(grant.expiresAt) > now),
          ),
        )
      },
      Math.max(0, next - Date.now()),
    )
    return () => window.clearTimeout(timeout)
  }, [accessByHistory])
  return { accessByHistory, setAccessByHistory }
}

function useHistoryState(base: string): HistoryState {
  const [query, setQuery] = useState<HistoryQuery>(initialQuery)
  const [list, setList] = useState<HistoryState['list']>(null)
  const [detail, setDetail] = useState<HistoryState['detail']>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const { accessByHistory, setAccessByHistory } = useHistoryAccessCache()
  const [loadingList, setLoadingList] = useState(false)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<HistoryState['deleteTarget']>(null)
  const [restoreSummary, setRestoreSummary] = useState<HistoryState['restoreSummary']>(null)
  const previousBaseRef = useRef(base)
  useEffect(() => {
    if (previousBaseRef.current === base) return
    previousBaseRef.current = base
    setQuery(initialQuery())
    setList(null)
    setDetail(null)
    setSelectedId(null)
    setAccessByHistory({})
    setLoadingList(false)
    setLoadingDetail(false)
    setBusy(null)
    setError(null)
    setNotice(null)
    setDeleteTarget(null)
    setRestoreSummary(null)
  }, [base, setAccessByHistory])
  return {
    query,
    list,
    detail,
    selectedId,
    accessByHistory,
    loadingList,
    loadingDetail,
    busy,
    error,
    notice,
    deleteTarget,
    restoreSummary,
    setQuery,
    setList,
    setDetail,
    setSelectedId,
    setAccessByHistory,
    setLoadingList,
    setLoadingDetail,
    setBusy,
    setError,
    setNotice,
    setDeleteTarget,
    setRestoreSummary,
  }
}

function useHistoryLoader(base: string, state: HistoryState) {
  const { setList, setLoadingList, setError } = state
  const latest = useRef(0)
  const activeBase = useRef(base)
  activeBase.current = base
  const inFlight = useRef<{ key: string; request: number; promise: Promise<void> } | null>(null)
  const loadList = useCallback(
    (target: HistoryQuery, fallback = '历史版本加载失败'): Promise<void> => {
      const key = JSON.stringify([base, target.query, target.version, target.deleted, target.offset])
      const pending = inFlight.current
      if (pending?.key === key) return pending.promise
      const request = ++latest.current
      const current = () => request === latest.current && activeBase.current === base
      setLoadingList(true)
      const promise = (async () => {
        try {
          const loaded = await fetchProjectHistoryList(base, {
            query: target.query,
            version: target.version,
            deleted: target.deleted,
            offset: target.offset,
            limit: PAGE_SIZE,
          })
          if (current()) setList(loaded)
        } catch (cause) {
          if (!current()) return
          setList(null)
          setError(historyErrorText(cause, fallback))
        } finally {
          if (current()) setLoadingList(false)
          if (inFlight.current?.request === request) inFlight.current = null
        }
      })()
      inFlight.current = { key, request, promise }
      return promise
    },
    [base, setError, setList, setLoadingList],
  )
  useEffect(() => {
    void loadList(initialQuery())
  }, [loadList])
  useEffect(
    () => () => {
      latest.current += 1
    },
    [base],
  )
  return loadList
}

function useHistoryQueryControls(
  state: HistoryState,
  clearSelection: () => void,
  loadList: (target: HistoryQuery) => Promise<void>,
) {
  const changeQuery = (next: HistoryQuery): void => {
    clearSelection()
    state.setQuery(next)
    state.setError(null)
    state.setNotice(null)
    state.setRestoreSummary(null)
    state.setDeleteTarget(null)
    void loadList(next)
  }
  const setDeleted = (deleted: boolean): void => {
    changeQuery({ ...state.query, deleted, offset: 0 })
  }
  const search = (input: { query: string; version: number | null }): void => {
    changeQuery({ ...state.query, query: input.query.trim(), version: input.version, offset: 0 })
  }
  const goNextPage = (): void => {
    if (state.list?.nextOffset == null) return
    changeQuery({ ...state.query, offset: state.list.nextOffset })
  }
  const goPrevPage = (): void => {
    if (state.query.offset <= 0) return
    changeQuery({ ...state.query, offset: Math.max(0, state.query.offset - PAGE_SIZE) })
  }
  return { setDeleted, search, goNextPage, goPrevPage, retryList: () => changeQuery(state.query) }
}

function useHistorySelection(base: string, state: HistoryState) {
  const { selectedId, setSelectedId, setDetail, setLoadingDetail, setError } = state
  const latest = useRef(0)
  const activeBase = useRef(base)
  activeBase.current = base
  const current = (request: number) => request === latest.current && activeBase.current === base
  const clearSelection = () => {
    latest.current++
    setDetail(null)
    setSelectedId(null)
    setLoadingDetail(false)
  }
  const select = async (historyId: string, refresh = false): Promise<void> => {
    const request = ++latest.current
    if (!refresh) setDetail(null)
    setSelectedId(historyId)
    setLoadingDetail(true)
    setError(null)
    try {
      const detail = await fetchProjectHistoryDetail(base, historyId)
      if (current(request)) setDetail(detail)
    } catch (cause) {
      if (current(request)) setError(historyErrorText(cause, '历史版本详情加载失败'))
    } finally {
      if (current(request)) setLoadingDetail(false)
    }
  }
  const refreshSelected = async (historyId: string): Promise<void> => {
    if (selectedId !== historyId) return
    await select(historyId, true)
  }
  useEffect(
    () => () => {
      latest.current += 1
    },
    [base],
  )
  return { select, refreshSelected, clearSelection }
}

export function useHistoryWorkspace(base: string) {
  const gate = useHistoryActionGate(base)
  const state = useHistoryState(base)
  const loadList = useHistoryLoader(base, state)
  const selection = useHistorySelection(base, state)
  const queryControls = useHistoryQueryControls(state, selection.clearSelection, loadList)
  const access = useHistoryAccess(base, state, gate)
  const references = useHistoryReferences(base, state, loadList, selection.refreshSelected, gate)
  const recycle = useHistoryRecycle(base, selection.clearSelection, state, loadList, gate)
  const restore = useHistoryRestore(base, selection.clearSelection, state, loadList, gate)
  return {
    query: state.query,
    list: state.list,
    detail: state.detail,
    selectedId: state.selectedId,
    accessByHistory: state.accessByHistory,
    loadingList: state.loadingList,
    loadingDetail: state.loadingDetail,
    busy: state.busy,
    error: state.error,
    notice: state.notice,
    deleteTarget: state.deleteTarget,
    restoreSummary: state.restoreSummary,
    ...queryControls,
    ...selection,
    ...access,
    ...references,
    ...recycle,
    ...restore,
  }
}

export type HistoryWorkspaceState = ReturnType<typeof useHistoryWorkspace>
