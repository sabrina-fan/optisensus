'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  addProjectHistoryReference,
  createProjectHistoryAccess,
  fetchProjectHistoryDetail,
  fetchProjectHistoryList,
  historyErrorText,
  recycleProjectHistory,
  releaseProjectHistoryReference,
  restoreProjectHistory,
} from '../../../../../../lib/project-history-client.ts'
import {
  HISTORY_RETENTION_DAYS,
  historyAccessAfterMutation,
  historyAccessSummary,
  historyDigestVerificationText,
  historyExpiryLabel,
  type HistoryAccessGrant,
} from '../../../../../../lib/project-history-model.ts'
import type {
  ProjectHistoryDetail,
  ProjectHistoryDigestVerification,
  ProjectHistoryEntry,
  ProjectHistoryList,
} from '../../../../../../lib/project-history-types.ts'

const PAGE_SIZE = 20

export type HistoryQuery = {
  query: string
  version: number | null
  deleted: boolean
  offset: number
}

type RestoreSummary = {
  historyId: string
  verification: ProjectHistoryDigestVerification | null
  text: string
}

type HistoryState = {
  query: HistoryQuery
  list: ProjectHistoryList | null
  detail: ProjectHistoryDetail | null
  selectedId: string | null
  accessByHistory: Record<string, HistoryAccessGrant | undefined>
  loadingList: boolean
  loadingDetail: boolean
  busy: string | null
  error: string | null
  notice: string | null
  deleteTarget: ProjectHistoryEntry | null
  restoreSummary: RestoreSummary | null
  setQuery: Dispatch<SetStateAction<HistoryQuery>>
  setList: Dispatch<SetStateAction<ProjectHistoryList | null>>
  setDetail: Dispatch<SetStateAction<ProjectHistoryDetail | null>>
  setSelectedId: Dispatch<SetStateAction<string | null>>
  setAccessByHistory: Dispatch<SetStateAction<Record<string, HistoryAccessGrant | undefined>>>
  setLoadingList: Dispatch<SetStateAction<boolean>>
  setLoadingDetail: Dispatch<SetStateAction<boolean>>
  setBusy: Dispatch<SetStateAction<string | null>>
  setError: Dispatch<SetStateAction<string | null>>
  setNotice: Dispatch<SetStateAction<string | null>>
  setDeleteTarget: Dispatch<SetStateAction<ProjectHistoryEntry | null>>
  setRestoreSummary: Dispatch<SetStateAction<RestoreSummary | null>>
}

function initialQuery(): HistoryQuery {
  return { query: '', version: null, deleted: false, offset: 0 }
}

function deletedNotice(expiresAt: string): string {
  return `已移入回收区并撤销旧访问链接，${historyExpiryLabel(expiresAt)}（保留 ${HISTORY_RETENTION_DAYS} 天）。`
}

function restoreSummaryOf(
  historyId: string,
  verification: ProjectHistoryDigestVerification | null,
): RestoreSummary | null {
  if (!verification) return null
  return {
    historyId,
    verification,
    text: historyDigestVerificationText(verification),
  }
}

function beginAction(state: HistoryState, label: string): void {
  state.setBusy(label)
  state.setError(null)
  state.setNotice(null)
}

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

function useHistoryState(): HistoryState {
  const [query, setQuery] = useState<HistoryQuery>(initialQuery)
  const [list, setList] = useState<ProjectHistoryList | null>(null)
  const [detail, setDetail] = useState<ProjectHistoryDetail | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const { accessByHistory, setAccessByHistory } = useHistoryAccessCache()
  const [loadingList, setLoadingList] = useState(false)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ProjectHistoryEntry | null>(null)
  const [restoreSummary, setRestoreSummary] = useState<RestoreSummary | null>(null)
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
  const loadList = useCallback(
    async (target: HistoryQuery, fallback = '历史版本加载失败'): Promise<void> => {
      const request = ++latest.current
      setLoadingList(true)
      try {
        const loaded = await fetchProjectHistoryList(base, {
          query: target.query,
          version: target.version,
          deleted: target.deleted,
          offset: target.offset,
          limit: PAGE_SIZE,
        })
        if (request === latest.current) setList(loaded)
      } catch (cause) {
        if (request !== latest.current) return
        setList(null)
        setError(historyErrorText(cause, fallback))
      } finally {
        if (request === latest.current) setLoadingList(false)
      }
    },
    [base, setError, setList, setLoadingList],
  )
  useEffect(() => {
    void loadList(initialQuery())
  }, [loadList])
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
      if (request === latest.current) setDetail(detail)
    } catch (cause) {
      if (request === latest.current) setError(historyErrorText(cause, '历史版本详情加载失败'))
    } finally {
      if (request === latest.current) setLoadingDetail(false)
    }
  }
  const refreshSelected = async (historyId: string): Promise<void> => {
    if (selectedId !== historyId) return
    await select(historyId, true)
  }
  return { select, refreshSelected, clearSelection }
}

function useHistoryAccess(base: string, state: HistoryState) {
  const createAccess = async (historyId: string, purpose: 'preview' | 'download'): Promise<void> => {
    const entry = state.list?.entries.find((item) => item.historyId === historyId)
    if (!entry || entry.deleted || entry.purged) return
    beginAction(state, `access:${purpose}:${historyId}`)
    try {
      const access = await createProjectHistoryAccess(base, historyId, { purpose })
      state.setAccessByHistory((current) => ({
        ...current,
        [historyId]: { ...access, historyUpdatedAt: entry.updatedAt },
      }))
      state.setNotice(historyAccessSummary(access))
    } catch (cause) {
      state.setError(historyErrorText(cause, '访问链接生成失败'))
    } finally {
      state.setBusy(null)
    }
  }
  return { createAccess }
}

function useHistoryReferences(
  base: string,
  state: HistoryState,
  loadList: (target: HistoryQuery) => Promise<void>,
  refreshSelected: (historyId: string) => Promise<void>,
) {
  const addReference = async (historyId: string): Promise<void> => {
    beginAction(state, `reference:${historyId}`)
    try {
      const outcome = await addProjectHistoryReference(base, historyId)
      await loadList(state.query)
      await refreshSelected(historyId)
      state.setNotice(
        outcome.created
          ? `已设为参考并占用对象持有（当前 ${outcome.activeReferenceCount} 个有效引用）。`
          : `已复用现有参考引用（当前 ${outcome.activeReferenceCount} 个有效引用），不会重复持有。`,
      )
    } catch (cause) {
      state.setError(historyErrorText(cause, '添加参考失败'))
    } finally {
      state.setBusy(null)
    }
  }
  const releaseReference = async (historyId: string, referenceId: string): Promise<void> => {
    beginAction(state, `release:${referenceId}`)
    try {
      const outcome = await releaseProjectHistoryReference(base, historyId, referenceId)
      await loadList(state.query)
      await refreshSelected(historyId)
      state.setNotice(`已释放参考引用（当前 ${outcome.activeReferenceCount} 个有效引用）。`)
    } catch (cause) {
      state.setError(historyErrorText(cause, '释放参考失败'))
    } finally {
      state.setBusy(null)
    }
  }
  return { addReference, releaseReference }
}

function useHistoryRecycle(
  base: string,
  clearSelection: () => void,
  state: HistoryState,
  loadList: (target: HistoryQuery) => Promise<void>,
) {
  const requestDelete = (entry: ProjectHistoryEntry): void => {
    state.setError(null)
    state.setNotice(null)
    state.setDeleteTarget(entry)
  }
  const cancelDelete = (): void => {
    state.setDeleteTarget(null)
  }
  const confirmDelete = async (): Promise<void> => {
    if (!state.deleteTarget) return
    const historyId = state.deleteTarget.historyId
    beginAction(state, `delete:${historyId}`)
    try {
      const outcome = await recycleProjectHistory(base, historyId, true)
      state.setDeleteTarget(null)
      state.setRestoreSummary(null)
      state.setAccessByHistory((current) => historyAccessAfterMutation(current, historyId))
      if (state.selectedId === historyId) clearSelection()
      await loadList(state.query)
      state.setNotice(deletedNotice(outcome.recycle.expiresAt))
    } catch (cause) {
      state.setError(historyErrorText(cause, '移入回收区失败'))
    } finally {
      state.setBusy(null)
    }
  }
  return { requestDelete, cancelDelete, confirmDelete }
}

function useHistoryRestore(
  base: string,
  clearSelection: () => void,
  state: HistoryState,
  loadList: (target: HistoryQuery) => Promise<void>,
) {
  const restore = async (historyId: string): Promise<void> => {
    beginAction(state, `restore:${historyId}`)
    state.setRestoreSummary(null)
    try {
      const outcome = await restoreProjectHistory(base, historyId)
      state.setRestoreSummary(restoreSummaryOf(historyId, outcome.digestVerification))
      if (outcome.restored)
        state.setAccessByHistory((current) => historyAccessAfterMutation(current, historyId))
      if (state.selectedId === historyId) clearSelection()
      await loadList(state.query)
      state.setNotice(
        outcome.restored
          ? '已从回收区恢复该历史成片，原访问链接保持撤销，请重新获取。'
          : '该历史成片未被删除，无需恢复。',
      )
    } catch (cause) {
      state.setError(historyErrorText(cause, '恢复历史版本失败'))
    } finally {
      state.setBusy(null)
    }
  }
  return { restore }
}

export function useHistoryWorkspace(base: string) {
  const state = useHistoryState()
  const loadList = useHistoryLoader(base, state)
  const selection = useHistorySelection(base, state)
  const queryControls = useHistoryQueryControls(state, selection.clearSelection, loadList)
  const access = useHistoryAccess(base, state)
  const references = useHistoryReferences(base, state, loadList, selection.refreshSelected)
  const recycle = useHistoryRecycle(base, selection.clearSelection, state, loadList)
  const restore = useHistoryRestore(base, selection.clearSelection, state, loadList)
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
