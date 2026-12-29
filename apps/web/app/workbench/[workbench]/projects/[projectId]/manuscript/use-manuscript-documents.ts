'use client'

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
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

type DocumentsDispatch = Dispatch<SetStateAction<DocumentsState>>

type RequestControl = {
  active: boolean
  identity: number
  revision: number
  reload: number
}

function useRequestControl() {
  const control = useRef<RequestControl>({ active: true, identity: 0, revision: 0, reload: 0 })
  useEffect(() => {
    const requestControl = control.current
    requestControl.active = true
    return () => {
      requestControl.active = false
      requestControl.identity += 1
      requestControl.revision += 1
      requestControl.reload += 1
    }
  }, [])
  return control
}

function loadedState(previous: DocumentsState, loaded: LoadedDocuments): DocumentsState {
  return {
    ...previous,
    manuscript: loaded.state,
    viewDetail: loaded.state.active,
    editorSeed: loaded.editorSeed,
    assets: loaded.assets,
    loadError: null,
    viewError: null,
    viewBusy: false,
    epoch: previous.epoch + 1,
  }
}

function useInitialLoad(
  base: string,
  editorBase: string,
  assetsBase: string,
  setState: DocumentsDispatch,
  control: { current: RequestControl },
): void {
  useEffect(() => {
    const requestControl = control.current
    const identity = (requestControl.identity += 1)
    requestControl.revision += 1
    const reload = (requestControl.reload += 1)
    const current = (): boolean =>
      requestControl.active && identity === requestControl.identity && reload === requestControl.reload
    setState((previous) => ({ ...INITIAL_DOCUMENTS, epoch: previous.epoch }))
    loadDocuments(base, editorBase, assetsBase)
      .then((loaded) => {
        if (!current()) return
        setState((previous) => ({ ...loadedState(previous, loaded), loading: false }))
      })
      .catch((cause: unknown) => {
        if (!current()) return
        setState((previous) => ({
          ...previous,
          loadError: errorMessageOf(cause, '原稿校对加载失败'),
          loading: false,
        }))
      })
    return () => {
      if (requestControl.identity === identity) requestControl.identity += 1
    }
  }, [base, editorBase, assetsBase, control, setState])
}

type DocumentActionContext = {
  base: string
  editorBase: string
  assetsBase: string
  active: ManuscriptRevisionDetail | null
  control: { current: RequestControl }
  identity: number
  setState: DocumentsDispatch
}

function createReloadAction(context: DocumentActionContext): () => Promise<string | null> {
  return async () => {
    const token = (context.control.current.reload += 1)
    const current = () =>
      context.control.current.active &&
      context.identity === context.control.current.identity &&
      token === context.control.current.reload
    if (!current()) return null
    context.setState((previous) => ({ ...previous, loading: true, loadError: null }))
    try {
      const loaded = await loadDocuments(context.base, context.editorBase, context.assetsBase)
      if (!current()) return null
      context.control.current.revision += 1
      context.setState((previous) => ({ ...loadedState(previous, loaded), loading: false }))
      return null
    } catch (cause) {
      if (!current()) return null
      const message = errorMessageOf(cause, '原稿校对重新加载失败')
      context.setState((previous) => ({ ...previous, loadError: message, loading: false }))
      return message
    }
  }
}

function createSelectionActions(context: DocumentActionContext) {
  const { active: activeDetail, control, identity, setState } = context
  const selectRevision = (revision: number) => {
    if (!control.current.active || identity !== control.current.identity) return
    const token = (control.current.revision += 1)
    const current = () =>
      control.current.active && identity === control.current.identity && token === control.current.revision
    const active = activeDetail
    if (active && active.revision === revision) {
      setState((previous) => ({ ...previous, viewDetail: active, viewError: null, viewBusy: false }))
      return
    }
    setState((previous) => ({ ...previous, viewBusy: true, viewError: null }))
    void fetchManuscriptRevision(context.base, revision)
      .then((detail) => {
        if (!current()) return
        setState((previous) => ({ ...previous, viewDetail: detail, viewError: null, viewBusy: false }))
      })
      .catch((cause: unknown) => {
        if (!current()) return
        setState((previous) => ({
          ...previous,
          viewError: errorMessageOf(cause, '原稿修订加载失败'),
          viewBusy: false,
        }))
      })
  }

  const viewLatest = () => {
    control.current.revision += 1
    setState((previous) => ({
      ...previous,
      viewDetail: previous.manuscript?.active ?? null,
      viewError: null,
      viewBusy: false,
    }))
  }

  const applyState = (manuscript: ManuscriptState) => {
    if (!control.current.active || identity !== control.current.identity) return
    control.current.revision += 1
    setState((previous) =>
      loadedState(previous, {
        state: manuscript,
        editorSeed: previous.editorSeed,
        assets: previous.assets,
      }),
    )
  }

  return { selectRevision, viewLatest, applyState }
}

export function useManuscriptDocuments(base: string, editorBase: string, assetsBase: string) {
  const [state, setState] = useState<DocumentsState>(INITIAL_DOCUMENTS)
  const control = useRequestControl()
  const identity = control.current.identity
  useInitialLoad(base, editorBase, assetsBase, setState, control)
  const context: DocumentActionContext = {
    base,
    editorBase,
    assetsBase,
    active: state.manuscript?.active ?? null,
    control,
    identity,
    setState,
  }
  const reloadAll = createReloadAction(context)
  const { selectRevision, viewLatest, applyState } = createSelectionActions(context)
  return { ...state, applyState, reloadAll, selectRevision, viewLatest }
}

export type ManuscriptDocuments = ReturnType<typeof useManuscriptDocuments>
