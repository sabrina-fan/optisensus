'use client'

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  getStudioCreationCatalog,
  refreshStudioSoundCatalog,
  type CreationCatalog,
  type CreationModeId,
  type CreationPlan,
} from '../../../../../../lib/book-studio-creation-client.ts'
import type { StudioBookDetail, StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import { errorText } from './book-studio-format.ts'
import {
  buildCreationRequest,
  type CreationAudio,
  type CreationFormValues,
  type RequestBuild,
} from './studio-creation-model.ts'

export type CreationBatchEntry = {
  key: string
  draftId: string
  revision: number | undefined
  request: Record<string, unknown>
  label: string
}

type SelectionState = {
  audio: CreationAudio
  mode: CreationModeId
  styleIds: string[]
  sourceExportId: string
  brief: string
  profileKey: string
  draftId: string | null
  plan: CreationPlan | null
}

type SelectionAction =
  | { type: 'audio'; audio: CreationAudio }
  | { type: 'mode'; mode: CreationModeId }
  | { type: 'toggle-style'; styleId: string; styles: CreationCatalog['styles']; maxStyles: number }
  | { type: 'toggle-all'; styles: CreationCatalog['styles']; maxStyles: number }
  | { type: 'source'; sourceExportId: string }
  | { type: 'brief'; brief: string }
  | { type: 'profile'; profileKey: string }
  | { type: 'draft'; draftId: string }
  | { type: 'draft-sync'; draftId: string | null }
  | { type: 'catalog-sync'; catalog: CreationCatalog }
  | { type: 'plan'; plan: CreationPlan | null }

function defaultProfileOf(catalog: CreationCatalog): string {
  return (
    catalog.defaultFreeProfileKey ??
    catalog.freeModels.find((entry) => entry.available)?.profileKey ??
    catalog.freeModels[0]?.profileKey ??
    ''
  )
}

function initialSelection(book: StudioBookDetail, draft: StudioDraft | null): SelectionState {
  return {
    mode: 'smart',
    audio: { profile: '', online: false },
    styleIds: [],
    sourceExportId: '',
    brief: '',
    profileKey: '',
    draftId: draft?.id ?? book.drafts[0]?.id ?? null,
    plan: null,
  }
}

function toggleStyleIds(
  state: SelectionState,
  action: Extract<SelectionAction, { type: 'toggle-style' }>,
): string[] {
  if (state.styleIds.includes(action.styleId)) {
    return state.styleIds.filter((entry) => entry !== action.styleId)
  }
  if (state.styleIds.length >= action.maxStyles) return state.styleIds
  return [...state.styleIds, action.styleId]
}

function syncedCatalog(state: SelectionState, catalog: CreationCatalog): SelectionState {
  const profileKey =
    state.profileKey.length > 0 && catalog.freeModels.some((entry) => entry.profileKey === state.profileKey)
      ? state.profileKey
      : defaultProfileOf(catalog)
  const sourceExportId = catalog.sources.some((entry) => entry.exportId === state.sourceExportId)
    ? state.sourceExportId
    : ''
  const soundCatalog = catalog.soundCatalog
  const onlineAvailable = soundCatalog?.configured
    ? soundCatalog.onlineEnabled || soundCatalog.fixture
    : catalog.cc0Preview === true
  const audio = state.audio.online && !onlineAvailable ? { ...state.audio, online: false } : state.audio
  return { ...state, profileKey, sourceExportId, audio }
}

type SelectionActionOf<T extends SelectionAction['type']> = Extract<SelectionAction, { type: T }>

const SELECTION_REDUCERS = {
  audio: (state: SelectionState, action: SelectionActionOf<'audio'>) => ({
    ...state,
    audio: action.audio,
    plan: null,
  }),
  mode: (state: SelectionState, action: SelectionActionOf<'mode'>) => ({
    ...state,
    mode: action.mode,
    plan: null,
  }),
  'toggle-style': (state: SelectionState, action: SelectionActionOf<'toggle-style'>) => ({
    ...state,
    styleIds: toggleStyleIds(state, action),
    plan: null,
  }),
  'toggle-all': (state: SelectionState, action: SelectionActionOf<'toggle-all'>) => {
    const all = action.styles.slice(0, action.maxStyles).map((entry) => entry.id)
    return {
      ...state,
      styleIds: state.styleIds.length === all.length ? [] : all,
      plan: null,
    }
  },
  source: (state: SelectionState, action: SelectionActionOf<'source'>) => ({
    ...state,
    sourceExportId: action.sourceExportId,
    plan: null,
  }),
  brief: (state: SelectionState, action: SelectionActionOf<'brief'>) => ({
    ...state,
    brief: action.brief,
    plan: null,
  }),
  profile: (state: SelectionState, action: SelectionActionOf<'profile'>) => ({
    ...state,
    profileKey: action.profileKey,
    plan: null,
  }),
  draft: (state: SelectionState, action: SelectionActionOf<'draft'>) => ({
    ...state,
    draftId: action.draftId,
    plan: null,
  }),
  'draft-sync': (state: SelectionState, action: SelectionActionOf<'draft-sync'>) => ({
    ...state,
    draftId: action.draftId,
    plan: null,
  }),
  'catalog-sync': (state: SelectionState, action: SelectionActionOf<'catalog-sync'>) =>
    syncedCatalog(state, action.catalog),
  plan: (state: SelectionState, action: SelectionActionOf<'plan'>) => ({
    ...state,
    plan: action.plan,
  }),
} satisfies {
  [K in SelectionAction['type']]: (state: SelectionState, action: SelectionActionOf<K>) => SelectionState
}

function selectionReducer(state: SelectionState, action: SelectionAction): SelectionState {
  const handler = SELECTION_REDUCERS[action.type] as (
    state: SelectionState,
    action: SelectionAction,
  ) => SelectionState
  return handler(state, action)
}

function selectionHandlers(
  dispatch: (action: SelectionAction) => void,
  catalog: CreationCatalog | null,
  maxStyles: number,
) {
  const styles = catalog?.styles ?? []
  return {
    chooseAudio: (audio: CreationAudio) => dispatch({ type: 'audio', audio }),
    chooseMode: (mode: CreationModeId) => dispatch({ type: 'mode', mode }),
    toggleStyle: (styleId: string) => dispatch({ type: 'toggle-style', styleId, styles, maxStyles }),
    toggleAllStyles: () => dispatch({ type: 'toggle-all', styles, maxStyles }),
    chooseSource: (sourceExportId: string) => dispatch({ type: 'source', sourceExportId }),
    changeBrief: (brief: string) => dispatch({ type: 'brief', brief }),
    chooseProfile: (profileKey: string) => dispatch({ type: 'profile', profileKey }),
    selectDraft: (draftId: string) => dispatch({ type: 'draft', draftId }),
  }
}

export type CreationSelectionController = ReturnType<typeof useCreationSelection>

export function useCreationSelection(
  catalog: CreationCatalog | null,
  book: StudioBookDetail,
  draft: StudioDraft | null,
  projectId: string,
) {
  const [state, dispatch] = useReducer(selectionReducer, undefined, () => initialSelection(book, draft))
  const maxStyles = catalog?.maxStyles ?? 30
  useEffect(() => {
    dispatch({ type: 'draft-sync', draftId: draft?.id ?? book.drafts[0]?.id ?? null })
  }, [book.id, draft?.id])
  useEffect(() => {
    if (catalog) dispatch({ type: 'catalog-sync', catalog })
  }, [catalog])
  const values = useMemo<CreationFormValues>(
    () => ({
      mode: state.mode,
      audio: state.audio,
      styleIds: state.styleIds,
      sourceExportId: state.sourceExportId,
      brief: state.brief,
      profileKey: state.profileKey,
    }),
    [state.audio, state.mode, state.styleIds, state.sourceExportId, state.brief, state.profileKey],
  )
  const category = book.drafts.find((d) => d.id === state.draftId)?.category
  const requestBuild = useMemo<RequestBuild>(
    () => buildCreationRequest(values, maxStyles, { projectId, category }),
    [values, maxStyles, projectId, category],
  )
  const handlers = useMemo(() => selectionHandlers(dispatch, catalog, maxStyles), [catalog, maxStyles])
  return {
    ...state,
    ...handlers,
    maxStyles,
    values,
    requestBuild,
    setPlan: (plan: CreationPlan | null) => dispatch({ type: 'plan', plan }),
  }
}

export type CreationFeedbackController = ReturnType<typeof useCreationFeedback>

export function useCreationFeedback() {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  return { busy, error, notice, setBusy, setError, setNotice }
}

export type CreationBatchController = ReturnType<typeof useCreationBatch>

export function useCreationBatch(bookId: string, maximum: number | undefined) {
  const [concurrency, setConcurrency] = useState<number>()
  useEffect(() => setConcurrency(undefined), [bookId])
  const overLimit = concurrency !== undefined && maximum !== undefined && concurrency > maximum
  const [entries, setEntries] = useState<CreationBatchEntry[]>([])
  const [checks, setChecks] = useState<Record<string, boolean>>({})
  const [enroll, setEnroll] = useState(true)
  const append = useCallback((entry: CreationBatchEntry) => setEntries((current) => [...current, entry]), [])
  const remove = useCallback(
    (key: string) => setEntries((current) => current.filter((entry) => entry.key !== key)),
    [],
  )
  const clear = useCallback(() => {
    setEntries([])
    setConcurrency(undefined)
  }, [])
  const setCheck = useCallback(
    (runId: string, checked: boolean) => setChecks((current) => ({ ...current, [runId]: checked })),
    [],
  )
  const clearCheck = useCallback((runId: string) => {
    setChecks((current) => {
      const next = { ...current }
      delete next[runId]
      return next
    })
  }, [])
  return {
    maximum,
    concurrency,
    setConcurrency,
    overLimit,
    entries,
    checks,
    enroll,
    setEnroll,
    append,
    remove,
    clear,
    setCheck,
    clearCheck,
  }
}

export type CreationCatalogController = ReturnType<typeof useCreationCatalog>

export function useCreationCatalog(base: string, book: StudioBookDetail) {
  const [catalog, setCatalog] = useState<CreationCatalog | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const [soundRefreshBusy, setSoundRefreshBusy] = useState(false)
  const [soundRefreshError, setSoundRefreshError] = useState<string | null>(null)
  const refresh = useCallback(() => setRefreshToken((value) => value + 1), [])
  const identity = `${base}\0${book.id}`
  const previousIdentity = useRef(identity)
  useCatalogLoad({
    base,
    book,
    identity,
    previousIdentity,
    refreshToken,
    setCatalog,
    setError,
    setSoundRefreshBusy,
    setSoundRefreshError,
    setLoading,
  })
  const refreshSoundCatalog = useCallback(async () => {
    if (soundRefreshBusy || !catalog?.soundCatalog?.canRefresh) return
    setSoundRefreshBusy(true)
    setSoundRefreshError(null)
    try {
      const soundCatalog = await refreshStudioSoundCatalog(base, book.id)
      if (previousIdentity.current === identity)
        setCatalog((current) => (current ? { ...current, soundCatalog } : current))
    } catch (caught) {
      if (previousIdentity.current === identity) setSoundRefreshError(errorText(caught))
    } finally {
      if (previousIdentity.current === identity) setSoundRefreshBusy(false)
    }
  }, [base, book.id, catalog?.soundCatalog?.canRefresh, identity, soundRefreshBusy])
  return {
    catalog,
    loading,
    error,
    setError,
    refresh,
    refreshSoundCatalog,
    soundRefreshBusy,
    soundRefreshError,
    forget: (id: string) =>
      setCatalog((current) =>
        current ? { ...current, runs: current.runs.filter((run) => run.id !== id) } : current,
      ),
  }
}

type CatalogLoadOptions = {
  base: string
  book: StudioBookDetail
  identity: string
  previousIdentity: { current: string }
  refreshToken: number
  setCatalog: (catalog: CreationCatalog | null) => void
  setError: (error: string | null) => void
  setSoundRefreshBusy: (busy: boolean) => void
  setSoundRefreshError: (error: string | null) => void
  setLoading: (busy: boolean) => void
}
function useCatalogLoad({
  base,
  book,
  identity,
  previousIdentity,
  refreshToken,
  setCatalog,
  setError,
  setSoundRefreshBusy,
  setSoundRefreshError,
  setLoading,
}: CatalogLoadOptions) {
  useEffect(() => {
    let active = true
    if (previousIdentity.current !== identity) {
      previousIdentity.current = identity
      setCatalog(null)
      setError(null)
      setSoundRefreshBusy(false)
      setSoundRefreshError(null)
    }
    setLoading(true)
    void (async () => {
      try {
        const next = await getStudioCreationCatalog(base, book.id)
        if (!active) return
        setCatalog(next)
        setError(null)
      } catch (caught) {
        if (active) setError(errorText(caught))
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [
    base,
    book,
    identity,
    refreshToken,
    previousIdentity,
    setCatalog,
    setError,
    setLoading,
    setSoundRefreshBusy,
    setSoundRefreshError,
  ])
}
