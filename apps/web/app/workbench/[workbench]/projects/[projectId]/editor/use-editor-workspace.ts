'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  EditorApiError,
  fetchEditorRevision,
  fetchEditorState,
  initializeEditor,
  saveEditorDraft,
} from '../../../../../../lib/editor-client.ts'
import { fetchPreviewAssets } from '../../../../../../lib/preview-client.ts'
import type { EditorRevisionDetail, EditorState, InitEditorForm } from '../../../../../../lib/editor-types.ts'
import type { PreviewAssetSummary } from '../../../../../../lib/preview-model.ts'
import { draftFromSnapshot, pauseTrimDraftFromSnapshot } from '../../../../../../lib/editor-model.ts'
import { useEditorDraft } from './use-editor-draft.ts'
import { useEditorPauseTrim } from './use-editor-pause-trim.ts'
import { useLatestRequest, useSingleFlight, type SingleFlight } from './use-request-controls.ts'

function errorMessageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

function selectionError(cause: unknown, action: string) {
  const reason =
    cause instanceof EditorApiError && !/[:/?=&]|token|signature|credential/iu.test(cause.message)
      ? cause.message
      : '请检查素材是否可读、是否有访问权限及网络连接。'
  return action + '未完成。' + reason + ' 已保留当前选择和填写内容。'
}

function isStaleError(error: unknown): error is EditorApiError {
  return (
    error instanceof EditorApiError &&
    (error.code === 'EDITOR_REVISION_STALE' || error.code === 'EDITOR_PROJECT_STALE')
  )
}

function useEditorDocuments(base: string) {
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [viewDetail, setViewDetail] = useState<EditorRevisionDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [epoch, setEpoch] = useState(0)
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    fetchEditorState(base)
      .then((state) => {
        if (cancelled) return
        setEditor(state)
        setViewDetail(state.active)
        setEpoch((value) => value + 1)
      })
      .catch((cause: unknown) => {
        if (!cancelled) setLoadError(errorMessageOf(cause, '工程剪辑加载失败'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [base])
  return { editor, viewDetail, loading, loadError, epoch, setEditor, setViewDetail, setEpoch }
}

function useEditorAssets(assetsBase: string) {
  const [assets, setAssets] = useState<PreviewAssetSummary[]>([])
  const [assetError, setAssetError] = useState<string | null>(null)
  const reloadAssets = useCallback(() => {
    return fetchPreviewAssets(assetsBase)
      .then((list) => {
        setAssets(list)
        setAssetError(null)
      })
      .catch((cause: unknown) => {
        setAssetError(errorMessageOf(cause, '素材列表加载失败'))
        throw cause
      })
  }, [assetsBase])
  useEffect(() => {
    reloadAssets().catch(() => undefined)
  }, [reloadAssets])
  return { assets, assetError, reloadAssets }
}

function useEditorActivity() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  return { busy, error, notice, conflict, setBusy, setError, setNotice, setConflict }
}

type EditorDocuments = ReturnType<typeof useEditorDocuments>
type EditorAssets = ReturnType<typeof useEditorAssets>
type EditorActivity = ReturnType<typeof useEditorActivity>

function useRevisionView(base: string, docs: EditorDocuments, activity: EditorActivity) {
  const { editor, setViewDetail } = docs
  const { setBusy, setError } = activity
  const latest = useLatestRequest()
  const { begin, invalidate, isCurrent } = latest
  const selectRevision = useCallback(
    (revision: number) => {
      const active = editor ? editor.active : null
      if (active && active.revision === revision) {
        invalidate()
        setViewDetail(active)
        setBusy(false)
        setError(null)
        return
      }
      const request = begin()
      setBusy(true)
      setError(null)
      fetchEditorRevision(base, revision)
        .then((detail) => {
          if (!isCurrent(request)) return
          setViewDetail(detail)
          setError(null)
        })
        .catch((cause: unknown) => {
          if (isCurrent(request)) setError(errorMessageOf(cause, '工程修订加载失败'))
        })
        .finally(() => {
          if (isCurrent(request)) setBusy(false)
        })
    },
    [base, editor, setViewDetail, setBusy, setError, begin, invalidate, isCurrent],
  )
  const viewLatest = useCallback(() => {
    invalidate()
    setViewDetail(editor ? editor.active : null)
    setBusy(false)
    setError(null)
  }, [editor, setViewDetail, setBusy, setError, invalidate])
  return { selectRevision, viewLatest, invalidate }
}

function useEditorReload(input: {
  base: string
  docs: EditorDocuments
  assets: EditorAssets
  activity: EditorActivity
  invalidateView: () => void
  singleFlight: SingleFlight
}) {
  const { base, docs, assets, activity, invalidateView, singleFlight } = input
  const { reloadAssets } = assets
  const { setEditor, setViewDetail, setEpoch } = docs
  const { setBusy, setError, setNotice, setConflict } = activity
  return useCallback(
    () =>
      singleFlight(async () => {
        invalidateView()
        setBusy(true)
        try {
          const [state] = await Promise.all([fetchEditorState(base), reloadAssets()])
          setEditor(state)
          setViewDetail(state.active)
          setError(null)
          setConflict(null)
          setNotice('已重新加载最新修订。')
          setEpoch((value) => value + 1)
          return true
        } catch (cause) {
          setError(errorMessageOf(cause, '工程剪辑重新加载失败'))
          return false
        } finally {
          setBusy(false)
        }
      }, false),
    [
      base,
      reloadAssets,
      invalidateView,
      singleFlight,
      setEditor,
      setViewDetail,
      setEpoch,
      setBusy,
      setError,
      setNotice,
      setConflict,
    ],
  )
}

type WriteContext = {
  base: string
  docs: EditorDocuments
  activity: EditorActivity
  invalidateView: () => void
  singleFlight: SingleFlight
  projectVersion: number
}
function useEditorInitialize(context: WriteContext) {
  const { base, docs, activity, invalidateView, singleFlight, projectVersion } = context
  const { setEditor, setViewDetail, setEpoch } = docs
  const { setBusy, setError, setNotice, setConflict } = activity
  return useCallback(
    (form: InitEditorForm, source: { id: string; versionId: string }): Promise<boolean> =>
      singleFlight(async () => {
        invalidateView()
        setBusy(true)
        setError(null)
        setConflict(null)
        setNotice(null)
        try {
          const state = await initializeEditor(base, form, source, projectVersion)
          setEditor(state)
          setViewDetail(state.active)
          setNotice('时间线已初始化，已保存初版修订 0。')
          setEpoch((value) => value + 1)
          return true
        } catch (cause) {
          setError(selectionError(cause, '初始化'))
          return false
        } finally {
          setBusy(false)
        }
      }, false),
    [
      base,
      invalidateView,
      singleFlight,
      projectVersion,
      setEditor,
      setViewDetail,
      setEpoch,
      setBusy,
      setError,
      setNotice,
      setConflict,
    ],
  )
}

function useEditorSave(context: WriteContext) {
  const { base, docs, activity, invalidateView, singleFlight, projectVersion } = context
  const { setEditor, setViewDetail, setEpoch } = docs
  const { setBusy, setError, setNotice, setConflict } = activity
  return useCallback(
    (payload: Parameters<typeof saveEditorDraft>[1]): Promise<boolean> =>
      singleFlight(async () => {
        invalidateView()
        setBusy(true)
        setError(null)
        setConflict(null)
        setNotice(null)
        try {
          const state = await saveEditorDraft(base, payload, projectVersion)
          setEditor(state)
          setViewDetail(state.active)
          setNotice(`已另存为修订 ${state.currentRevision ?? ''}，旧修订仍保留。`)
          setEpoch((value) => value + 1)
          return true
        } catch (cause) {
          const message = selectionError(cause, '另存修订')
          setError(message)
          if (isStaleError(cause)) setConflict(message)
          return false
        } finally {
          setBusy(false)
        }
      }, false),
    [
      base,
      invalidateView,
      singleFlight,
      projectVersion,
      setEditor,
      setViewDetail,
      setEpoch,
      setBusy,
      setError,
      setNotice,
      setConflict,
    ],
  )
}

function useRevisionDraft(base: string, detail: EditorRevisionDetail | null, epoch: number) {
  const snapshot = detail?.snapshot ?? null
  const draft = useEditorDraft(snapshot, epoch)
  const pauseTrim = useEditorPauseTrim(base, snapshot, epoch)
  return { ...draft, pauseTrim }
}

function hasChanges(detail: EditorRevisionDetail, state: ReturnType<typeof useRevisionDraft>) {
  const snapshot = detail.snapshot
  return (
    JSON.stringify(state.draft) !== JSON.stringify(draftFromSnapshot(snapshot)) ||
    JSON.stringify(state.pauseTrim.draft) !== JSON.stringify(pauseTrimDraftFromSnapshot(snapshot))
  )
}

function useWorkingDraft(context: WriteContext) {
  const { base, docs, activity } = context
  const latest = docs.editor?.active ?? null
  const [copy, setCopy] = useState<EditorRevisionDetail | null>(null)
  const [held, hold] = useState<{ detail: EditorRevisionDetail; epoch: number } | null>(null)
  const original = useRevisionDraft(base, held?.detail ?? latest, held?.epoch ?? docs.epoch)
  const branch = useRevisionDraft(base, copy, 0)
  const save = useEditorSave(context)
  const discardCopy = () => {
    setCopy(null)
    docs.setViewDetail(latest)
    activity.setError(null)
  }
  return {
    ...(copy ? branch : original),
    copyRevision: copy?.revision,
    heldRevision: held?.detail.revision,
    resetDraft: () => {
      hold(null)
      setCopy(null)
    },
    startCopy: () => {
      if (copy || activity.busy || !docs.viewDetail || docs.viewDetail.revision === latest?.revision) return
      setCopy(docs.viewDetail)
      activity.setError(null)
      activity.setNotice(null)
    },
    discardCopy,
    save: async (input: Parameters<typeof save>[0]) => {
      const keep = copy && latest && hasChanges(latest, original)
      const saved = await save(input)
      if (saved) {
        hold(keep ? (held ?? { detail: latest, epoch: docs.epoch }) : null)
        setCopy(null)
      }
      return saved
    },
  }
}

export function useEditorWorkspace(base: string, assetsBase: string, projectVersion: number) {
  const docs = useEditorDocuments(base)
  const assets = useEditorAssets(assetsBase)
  const activity = useEditorActivity()
  const singleFlight = useSingleFlight()
  const { selectRevision, viewLatest, invalidate: invalidateView } = useRevisionView(base, docs, activity)
  const reload = useEditorReload({ base, docs, assets, activity, invalidateView, singleFlight })
  const context = {
    base,
    docs,
    activity,
    invalidateView,
    singleFlight,
    projectVersion: docs.editor?.projectVersion ?? projectVersion,
  }
  const initialize = useEditorInitialize(context)
  const working = useWorkingDraft(context)
  return {
    editor: docs.editor,
    viewDetail: docs.viewDetail,
    assets: assets.assets,
    layers: docs.editor?.layers ?? [],
    loading: docs.loading,
    busy: activity.busy,
    error: activity.error,
    loadError: docs.loadError,
    assetError: assets.assetError,
    notice: activity.notice,
    conflict: activity.conflict,
    ...working,
    selectRevision,
    viewLatest,
    reload: async () => {
      if (await reload()) working.resetDraft()
    },
    initialize,
  }
}

export type EditorWorkspaceState = ReturnType<typeof useEditorWorkspace>
