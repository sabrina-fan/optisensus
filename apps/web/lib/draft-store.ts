'use client'

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { listDraftAssets, listDrafts, readDraft, type DraftResult } from './draft-client.ts'
import {
  toDraftSummary,
  type DraftAssetOption,
  type DraftGrantView,
  type DraftSummaryView,
  type DraftView,
} from './draft-model.ts'

type DraftNotice = { tone: 'success' | 'error' | 'info'; text: string }

export type DraftStore = {
  sequence: { current: number }
  drafts: DraftSummaryView[]
  setDrafts: Dispatch<SetStateAction<DraftSummaryView[]>>
  assets: DraftAssetOption[]
  setAssets: Dispatch<SetStateAction<DraftAssetOption[]>>
  selected: DraftView | undefined
  setSelected: Dispatch<SetStateAction<DraftView | undefined>>
  grant: DraftGrantView | undefined
  setGrant: Dispatch<SetStateAction<DraftGrantView | undefined>>
  loading: boolean
  setLoading: Dispatch<SetStateAction<boolean>>
  busyKey: string | undefined
  setBusyKey: Dispatch<SetStateAction<string | undefined>>
  notice: DraftNotice | undefined
  setNotice: Dispatch<SetStateAction<DraftNotice | undefined>>
}

export function useDraftStore(): DraftStore {
  const sequence = useRef(0)
  const [drafts, setDrafts] = useState<DraftSummaryView[]>([])
  const [assets, setAssets] = useState<DraftAssetOption[]>([])
  const [selected, setSelected] = useState<DraftView | undefined>(undefined)
  const [grant, setGrant] = useState<DraftGrantView | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [busyKey, setBusyKey] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState<DraftNotice | undefined>(undefined)
  return {
    sequence,
    drafts,
    setDrafts,
    assets,
    setAssets,
    selected,
    setSelected,
    grant,
    setGrant,
    loading,
    setLoading,
    busyKey,
    setBusyKey,
    notice,
    setNotice,
  }
}

export function applyDraftDetail(store: DraftStore, draft: DraftView): void {
  store.setSelected(draft)
  const summary = toDraftSummary(draft)
  store.setDrafts((current) => {
    if (!current.some((item) => item.draftId === draft.draftId)) return [summary, ...current]
    return current.map((item) => (item.draftId === draft.draftId ? summary : item))
  })
}

async function loadInitialDetail(
  store: DraftStore,
  base: string,
  draftId: string,
  token: number,
): Promise<DraftNotice | undefined> {
  const result = await readDraft(base, draftId)
  if (store.sequence.current !== token) return undefined
  if (result.ok) {
    store.setSelected(result.data)
    store.setGrant(undefined)
    return undefined
  }
  return { tone: 'error', text: result.message }
}

function applyDraftsResult(
  store: DraftStore,
  result: DraftResult<DraftSummaryView[]>,
): DraftNotice | undefined {
  if (result.ok) {
    store.setDrafts(result.data)
    return undefined
  }
  store.setDrafts([])
  return { tone: 'error', text: result.message }
}

function applyAssetsResult(
  store: DraftStore,
  result: DraftResult<DraftAssetOption[]>,
): DraftNotice | undefined {
  if (result.ok) {
    store.setAssets(result.data)
    return undefined
  }
  store.setAssets([])
  return { tone: 'error', text: result.message }
}

function resolveTargetDraftId(
  store: DraftStore,
  drafts: DraftResult<DraftSummaryView[]>,
  preferredDraftId?: string | null,
): string | undefined {
  const first = drafts.ok ? drafts.data[0]?.draftId : undefined
  if (preferredDraftId === null) return first
  return preferredDraftId ?? store.selected?.draftId ?? first
}

async function syncSelectedDraft(
  store: DraftStore,
  base: string,
  drafts: DraftResult<DraftSummaryView[]>,
  preferredDraftId: string | null | undefined,
  token: number,
): Promise<DraftNotice | undefined> {
  const targetId = resolveTargetDraftId(store, drafts, preferredDraftId)
  if (targetId) return loadInitialDetail(store, base, targetId, token)
  store.setSelected(undefined)
  store.setGrant(undefined)
  return undefined
}

export async function refreshDraftWorkspace(
  store: DraftStore,
  base: string,
  assetsPath: string,
  preferredDraftId?: string | null,
): Promise<void> {
  const token = ++store.sequence.current
  store.setLoading(true)
  store.setNotice(undefined)
  const [drafts, assets] = await Promise.all([listDrafts(base), listDraftAssets(assetsPath)])
  if (store.sequence.current !== token) return
  const draftsNotice = applyDraftsResult(store, drafts)
  const assetsNotice = applyAssetsResult(store, assets)
  const listNotice = draftsNotice ?? assetsNotice
  const detailNotice = await syncSelectedDraft(store, base, drafts, preferredDraftId, token)
  if (store.sequence.current !== token) return
  const notice = listNotice ?? detailNotice
  if (notice) store.setNotice(notice)
  store.setLoading(false)
}

export function useDraftLoad(store: DraftStore, base: string, assetsPath: string): void {
  useEffect(() => {
    store.setSelected(undefined)
    store.setGrant(undefined)
    void refreshDraftWorkspace(store, base, assetsPath, null)
  }, [base, assetsPath])
}
