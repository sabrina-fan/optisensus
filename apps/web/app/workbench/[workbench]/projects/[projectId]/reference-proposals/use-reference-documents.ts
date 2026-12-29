'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  fetchReferenceAnalysis,
  fetchReferenceOverview,
  referenceErrorText,
} from '../../../../../../lib/reference-proposal-client.ts'
import {
  boundReferenceStudy,
  referenceAssetKey,
  reopenedReferenceAnalysis,
  videoAssetOptions,
} from '../../../../../../lib/reference-proposal-model.ts'
import type {
  ReferenceAnalysis,
  ReferenceOverview,
  ReferenceProposal,
  ReferenceVideoAsset,
} from '../../../../../../lib/reference-proposal-types.ts'
import { fetchModelCapabilities } from '../../../../../../lib/model-settings-client.ts'
import type { ModelCapability } from '../../../../../../lib/model-settings-types.ts'
import { fetchPreviewAssets } from '../../../../../../lib/preview-client.ts'
import type { ReferenceRequestControl } from './reference-request-control.ts'

type ReferenceWorkspaceState = {
  overview: ReferenceOverview | null
  assets: ReferenceVideoAsset[]
  profiles: ModelCapability[]
  selectedAssetKey: string
  selectedProfileKey: string
  startSeconds: string
  endSeconds: string
  selectedAnalysis: ReferenceAnalysis | null
  selectedProposalId: string | null
  loading: boolean
  busy: string | null
  loadError: string | null
  error: string | null
  notice: string | null
}

const initialState: ReferenceWorkspaceState = {
  overview: null,
  assets: [],
  profiles: [],
  selectedAssetKey: '',
  selectedProfileKey: '',
  startSeconds: '0.5',
  endSeconds: '2',
  selectedAnalysis: null,
  selectedProposalId: null,
  loading: true,
  busy: null,
  loadError: null,
  error: null,
  notice: null,
}

function resolveProposalId(overview: ReferenceOverview, current: string | null): string | null {
  if (current && overview.proposals.some((entry) => entry.proposalId === current)) return current
  if (overview.state.activeProposalId) return overview.state.activeProposalId
  return overview.proposals.findLast((entry) => entry.matchesCurrentSource)?.proposalId ?? null
}

function detailAnalysisId(overview: ReferenceOverview): string | undefined {
  if (overview.state.kind !== 'reference') return undefined
  const value = overview.state.detail.analysisId
  return typeof value === 'string' ? value : undefined
}

async function loadCurrentAnalysis(
  base: string,
  overview: ReferenceOverview,
): Promise<ReferenceAnalysis | null> {
  const analysisId = detailAnalysisId(overview)
  if (!analysisId) return null
  try {
    return await fetchReferenceAnalysis(base, analysisId)
  } catch {
    return null
  }
}

async function fetchResources(base: string, assetsBase: string, modelsBase: string) {
  const [overview, rawAssets, profiles] = await Promise.all([
    fetchReferenceOverview(base),
    fetchPreviewAssets(assetsBase),
    fetchModelCapabilities(modelsBase, 'style.propose').catch(() => []),
  ])
  return { overview, assets: videoAssetOptions(rawAssets), profiles }
}

function nextAssetKey(previous: string, assets: ReferenceVideoAsset[]): string {
  if (assets.some((asset) => referenceAssetKey(asset) === previous)) return previous
  return assets[0] ? referenceAssetKey(assets[0]) : ''
}

function applyLoaded(
  previous: ReferenceWorkspaceState,
  loaded: {
    overview: ReferenceOverview
    assets: ReferenceVideoAsset[]
    profiles: ModelCapability[]
    analysis: ReferenceAnalysis | null
  },
): ReferenceWorkspaceState {
  const { overview, assets, profiles, analysis } = loaded
  const study = boundReferenceStudy(overview.state, assets, {
    selectedAssetKey: nextAssetKey(previous.selectedAssetKey, assets),
    startSeconds: previous.startSeconds,
    endSeconds: previous.endSeconds,
  })
  return {
    ...previous,
    overview,
    assets,
    profiles,
    selectedAssetKey: study.selectedAssetKey,
    selectedProfileKey: previous.selectedProfileKey || profiles[0]?.profileKey || '',
    startSeconds: study.startSeconds,
    endSeconds: study.endSeconds,
    selectedAnalysis: reopenedReferenceAnalysis(
      analysis,
      previous.selectedAnalysis,
      detailAnalysisId(overview),
    ),
    selectedProposalId: resolveProposalId(overview, previous.selectedProposalId),
    loading: false,
    loadError: null,
  }
}

function matchingAnalysis(state: ReferenceWorkspaceState) {
  const analysis = state.selectedAnalysis
  const current =
    analysis?.matchesCurrentSource &&
    analysis.analysisId === state.overview?.state.detail.analysisId &&
    referenceAssetKey(analysis.source) === state.selectedAssetKey &&
    state.startSeconds.trim() &&
    Number(state.startSeconds) === analysis.interval.startSeconds &&
    state.endSeconds.trim() &&
    Number(state.endSeconds) === analysis.interval.endSeconds
  return current ? analysis : null
}

export function useReferenceDocuments(
  base: string,
  assetsBase: string,
  modelsBase: string,
  control: ReferenceRequestControl,
) {
  const [state, setState] = useState<ReferenceWorkspaceState>(initialState)
  const scopeKey = JSON.stringify([base, assetsBase, modelsBase])
  const inFlightLoadRef = useRef<{ scopeKey: string; token: number; promise: Promise<void> } | null>(null)
  const patch = useCallback((changes: Partial<ReferenceWorkspaceState>) => {
    setState((previous) => ({ ...previous, ...changes }))
  }, [])

  const load = useCallback((): Promise<void> => {
    const pending = inFlightLoadRef.current
    if (pending?.scopeKey === scopeKey) return pending.promise
    const token = control.nextSequence()
    setState((previous) => ({ ...previous, loading: true, loadError: null }))
    const promise = (async () => {
      try {
        const resources = await fetchResources(base, assetsBase, modelsBase)
        if (!control.isLatestSequence(token)) return
        const analysis = await loadCurrentAnalysis(base, resources.overview)
        if (!control.isLatestSequence(token)) return
        setState((previous) => applyLoaded(previous, { ...resources, analysis }))
      } catch (cause) {
        if (!control.isLatestSequence(token)) return
        setState((previous) => ({
          ...previous,
          loading: false,
          loadError: referenceErrorText(cause, '参考片研究加载失败'),
        }))
      } finally {
        if (inFlightLoadRef.current?.token === token) inFlightLoadRef.current = null
      }
    })()
    inFlightLoadRef.current = { scopeKey, token, promise }
    return promise
  }, [assetsBase, base, control, modelsBase, scopeKey])

  useEffect(() => {
    void load()
  }, [load])

  const selectedProposal: ReferenceProposal | null =
    state.overview?.proposals.find((entry) => entry.proposalId === state.selectedProposalId) ?? null

  return {
    ...state,
    selectedAnalysis: matchingAnalysis(state),
    selectedProposal,
    patch,
    refresh: load,
    selectAsset: (key: string) => patch({ selectedAssetKey: key }),
    selectProfile: (key: string) => patch({ selectedProfileKey: key }),
    selectProposal: (id: string | null) => patch({ selectedProposalId: id }),
    setStartSeconds: (value: string) => patch({ startSeconds: value }),
    setEndSeconds: (value: string) => patch({ endSeconds: value }),
  }
}

export type ReferenceDocumentsController = ReturnType<typeof useReferenceDocuments>
