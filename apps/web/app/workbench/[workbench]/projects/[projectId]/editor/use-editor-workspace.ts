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
import { useEditorDraft } from './use-editor-draft.ts'
import { useEditorPauseTrim } from './use-editor-pause-trim.ts'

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
  return error instanceof EditorApiError && error.code === 'EDITOR_REVISION_STALE'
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
  const selectRevision = useCallback(
    (revision: number) => {
      const active = editor ? editor.active : null
      if (active && active.revision === revision) {
        setViewDetail(active)
        return
      }
      setBusy(true)
      fetchEditorRevision(base, revision)
        .then((detail) => {
          setViewDetail(detail)
          setError(null)
        })
        .catch((cause: unknown) => setError(errorMessageOf(cause, '工程修订加载失败')))
        .finally(() => setBusy(false))
    },
    [base, editor, setViewDetail, setBusy, setError],
  )
  const viewLatest = useCallback(() => {
    setViewDetail(editor ? editor.active : null)
  }, [editor, setViewDetail])
  return { selectRevision, viewLatest }
}

function useEditorReload(
  base: string,
  docs: EditorDocuments,
  assets: EditorAssets,
  activity: EditorActivity,
) {
  const { reloadAssets } = assets
  const { setEditor, setViewDetail, setEpoch } = docs
  const { setBusy, setError, setNotice, setConflict } = activity
  return useCallback(() => {
    setBusy(true)
    Promise.all([fetchEditorState(base), reloadAssets()])
      .then(([state]) => {
        setEditor(state)
        setViewDetail(state.active)
        setError(null)
        setConflict(null)
        setNotice('已重新加载最新修订。')
        setEpoch((value) => value + 1)
      })
      .catch((cause: unknown) => setError(errorMessageOf(cause, '工程剪辑重新加载失败')))
      .finally(() => setBusy(false))
  }, [base, reloadAssets, setEditor, setViewDetail, setEpoch, setBusy, setError, setNotice, setConflict])
}

function useEditorInitialize(base: string, docs: EditorDocuments, activity: EditorActivity) {
  const { setEditor, setViewDetail, setEpoch } = docs
  const { setBusy, setError, setNotice, setConflict } = activity
  return useCallback(
    async (form: InitEditorForm, source: { id: string; versionId: string }): Promise<boolean> => {
      setBusy(true)
      setError(null)
      setConflict(null)
      setNotice(null)
      try {
        const state = await initializeEditor(base, form, source)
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
    },
    [base, setEditor, setViewDetail, setEpoch, setBusy, setError, setNotice, setConflict],
  )
}

function useEditorSave(base: string, docs: EditorDocuments, activity: EditorActivity) {
  const { setEditor, setViewDetail, setEpoch } = docs
  const { setBusy, setError, setNotice, setConflict } = activity
  return useCallback(
    async (payload: Parameters<typeof saveEditorDraft>[1]): Promise<boolean> => {
      setBusy(true)
      setError(null)
      setConflict(null)
      setNotice(null)
      try {
        const state = await saveEditorDraft(base, payload)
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
    },
    [base, setEditor, setViewDetail, setEpoch, setBusy, setError, setNotice, setConflict],
  )
}

export function useEditorWorkspace(base: string, assetsBase: string) {
  const docs = useEditorDocuments(base)
  const assets = useEditorAssets(assetsBase)
  const activity = useEditorActivity()
  const { selectRevision, viewLatest } = useRevisionView(base, docs, activity)
  const reload = useEditorReload(base, docs, assets, activity)
  const initialize = useEditorInitialize(base, docs, activity)
  const save = useEditorSave(base, docs, activity)
  const latestSnapshot = docs.editor?.active?.snapshot ?? null
  const draftState = useEditorDraft(latestSnapshot, docs.epoch)
  const pauseTrim = useEditorPauseTrim(base, latestSnapshot, docs.epoch)
  return {
    editor: docs.editor,
    viewDetail: docs.viewDetail,
    assets: assets.assets,
    loading: docs.loading,
    busy: activity.busy,
    error: activity.error,
    loadError: docs.loadError,
    assetError: assets.assetError,
    notice: activity.notice,
    conflict: activity.conflict,
    draft: draftState.draft,
    addReplacement: draftState.addReplacement,
    updateReplacement: draftState.updateReplacement,
    removeReplacement: draftState.removeReplacement,
    addSubtitle: draftState.addSubtitle,
    updateSubtitle: draftState.updateSubtitle,
    removeSubtitle: draftState.removeSubtitle,
    pauseTrim,
    selectRevision,
    viewLatest,
    reload,
    initialize,
    save,
  }
}

export type EditorWorkspaceState = ReturnType<typeof useEditorWorkspace>
