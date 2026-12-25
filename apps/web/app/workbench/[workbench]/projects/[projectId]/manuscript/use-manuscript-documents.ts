'use client'

import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { fetchEditorState } from '../../../../../../lib/editor-client.ts'
import { editorSeedOf, type ManuscriptTimelineSeed } from '../../../../../../lib/manuscript-model.ts'
import { fetchManuscriptRevision, fetchManuscriptState } from '../../../../../../lib/manuscript-client.ts'
import type { ManuscriptRevisionDetail, ManuscriptState } from '../../../../../../lib/manuscript-types.ts'
import { fetchPreviewAssets } from '../../../../../../lib/preview-client.ts'
import type { PreviewAssetSummary } from '../../../../../../lib/preview-model.ts'

function errorMessageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

type LoadedDocuments = {
  state: ManuscriptState
  editorSeed: ManuscriptTimelineSeed | null
  assets: PreviewAssetSummary[]
}

type DocumentsState = {
  manuscript: ManuscriptState | null
  viewDetail: ManuscriptRevisionDetail | null
  editorSeed: ManuscriptTimelineSeed | null
  assets: PreviewAssetSummary[]
  loading: boolean
  loadError: string | null
  viewError: string | null
  viewBusy: boolean
  epoch: number
}

const INITIAL_DOCUMENTS: DocumentsState = {
  manuscript: null,
  viewDetail: null,
  editorSeed: null,
  assets: [],
  loading: true,
  loadError: null,
  viewError: null,
  viewBusy: false,
  epoch: 0,
}

async function loadDocuments(base: string, editorBase: string, assetsBase: string): Promise<LoadedDocuments> {
  const [state, editor, assets] = await Promise.all([
    fetchManuscriptState(base),
    fetchEditorState(editorBase),
    fetchPreviewAssets(assetsBase),
  ])
  return { state, editorSeed: editorSeedOf(editor), assets }
}

function loadedState(previous: DocumentsState, loaded: LoadedDocuments): DocumentsState {
  return {
    ...previous,
    manuscript: loaded.state,
    viewDetail: loaded.state.active,
    editorSeed: loaded.editorSeed,
    assets: loaded.assets,
    epoch: previous.epoch + 1,
  }
}

type DocumentsDispatch = Dispatch<SetStateAction<DocumentsState>>

function useInitialLoad(
  base: string,
  editorBase: string,
  assetsBase: string,
  setState: DocumentsDispatch,
): void {
  useEffect(() => {
    let cancelled = false
    setState((previous) => ({ ...previous, loading: true, loadError: null }))
    loadDocuments(base, editorBase, assetsBase)
      .then((loaded) => {
        if (!cancelled) setState((previous) => loadedState(previous, loaded))
      })
      .catch((cause: unknown) => {
        if (cancelled) return
        setState((previous) => ({
          ...previous,
          loadError: errorMessageOf(cause, '原稿校对加载失败'),
        }))
      })
      .finally(() => {
        if (!cancelled) setState((previous) => ({ ...previous, loading: false }))
      })
    return () => {
      cancelled = true
    }
  }, [base, editorBase, assetsBase, setState])
}

function useReloadAll(
  base: string,
  editorBase: string,
  assetsBase: string,
  setState: DocumentsDispatch,
): () => Promise<string | null> {
  return async () => {
    setState((previous) => ({ ...previous, loading: true, loadError: null }))
    try {
      const loaded = await loadDocuments(base, editorBase, assetsBase)
      setState((previous) => loadedState(previous, loaded))
      return null
    } catch (cause) {
      const message = errorMessageOf(cause, '原稿校对重新加载失败')
      setState((previous) => ({ ...previous, loadError: message }))
      return message
    } finally {
      setState((previous) => ({ ...previous, loading: false }))
    }
  }
}

function useRevisionNavigation(
  base: string,
  manuscript: ManuscriptState | null,
  setState: DocumentsDispatch,
): { selectRevision: (revision: number) => void; viewLatest: () => void } {
  const selectRevision = (revision: number) => {
    const active = manuscript?.active ?? null
    if (active && active.revision === revision) {
      setState((previous) => ({ ...previous, viewDetail: active, viewError: null }))
      return
    }
    setState((previous) => ({ ...previous, viewBusy: true }))
    fetchManuscriptRevision(base, revision)
      .then((detail) => setState((previous) => ({ ...previous, viewDetail: detail, viewError: null })))
      .catch((cause: unknown) =>
        setState((previous) => ({
          ...previous,
          viewError: errorMessageOf(cause, '原稿修订加载失败'),
        })),
      )
      .finally(() => setState((previous) => ({ ...previous, viewBusy: false })))
  }
  const viewLatest = () => {
    setState((previous) => ({
      ...previous,
      viewDetail: previous.manuscript?.active ?? null,
      viewError: null,
    }))
  }
  return { selectRevision, viewLatest }
}

export function useManuscriptDocuments(base: string, editorBase: string, assetsBase: string) {
  const [state, setState] = useState<DocumentsState>(INITIAL_DOCUMENTS)
  useInitialLoad(base, editorBase, assetsBase, setState)
  const reloadAll = useReloadAll(base, editorBase, assetsBase, setState)
  const { selectRevision, viewLatest } = useRevisionNavigation(base, state.manuscript, setState)
  const applyState = (manuscript: ManuscriptState) => {
    setState((previous) =>
      loadedState(previous, {
        state: manuscript,
        editorSeed: previous.editorSeed,
        assets: previous.assets,
      }),
    )
  }
  return { ...state, applyState, reloadAll, selectRevision, viewLatest }
}

export type ManuscriptDocuments = ReturnType<typeof useManuscriptDocuments>
