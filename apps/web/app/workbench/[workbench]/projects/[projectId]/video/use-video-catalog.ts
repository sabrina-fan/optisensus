'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import {
  fetchVideoAssets,
  fetchVideoCreationModels,
  videoClientErrorOf,
} from '../../../../../../lib/video-generation-client.ts'
import { initialVideoDraft, videoPoliciesOf } from '../../../../../../lib/video-generation-model.ts'
import type {
  VideoAsset,
  VideoFormDraft,
  VideoModelPolicy,
} from '../../../../../../lib/video-generation-types.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import { awaitWithSignal, throwIfAborted } from './video-request-control.ts'

export type VideoCatalog = {
  models: ModelCapability[]
  assets: VideoAsset[]
  draft: VideoFormDraft | null
  policies: VideoModelPolicy[]
  selectedPolicy: VideoModelPolicy | undefined
  setDraft: Dispatch<SetStateAction<VideoFormDraft | null>>
  reloadAssets: () => Promise<void>
  publicState: Pick<
    VideoWorkspaceController,
    'loading' | 'loadError' | 'models' | 'policies' | 'selectedPolicy' | 'assets' | 'draft' | 'reload'
  >
}

type CatalogState = {
  scopeKey: string
  models: ModelCapability[]
  assets: VideoAsset[]
  draft: VideoFormDraft | null
  loading: boolean
  loadError: string | null
}

type CatalogSupport = {
  setState: Dispatch<SetStateAction<CatalogState>>
  scopeRef: { current: string }
  activeRef: { current: boolean }
  reloadSequenceRef: { current: number }
  assetSequenceRef: { current: number }
  reloadAbortRef: { current: AbortController | null }
}

function invalidateCatalogRequests(support: CatalogSupport): void {
  support.activeRef.current = false
  support.reloadSequenceRef.current += 1
  support.assetSequenceRef.current += 1
  support.reloadAbortRef.current?.abort()
}

function emptyCatalog(scopeKey: string, loading = true): CatalogState {
  return { scopeKey, models: [], assets: [], draft: null, loading, loadError: null }
}

function pickInitialPolicy(policies: readonly VideoModelPolicy[]): VideoModelPolicy | undefined {
  const availableWithPrompt = policies.find(
    (policy) => policy.profile.available && policy.profile.parameters.prompt !== undefined,
  )
  if (availableWithPrompt) return availableWithPrompt
  return policies.find((policy) => policy.profile.available) ?? policies[0]
}

function draftAfterReload(
  current: VideoFormDraft | null,
  policies: readonly VideoModelPolicy[],
): VideoFormDraft | null {
  if (current) {
    const existing = policies.find((policy) => policy.profile.profileKey === current.profileKey)
    if (existing) return current
  }
  const initialPolicy = pickInitialPolicy(policies)
  return initialPolicy ? initialVideoDraft(initialPolicy) : null
}

async function loadCatalog(
  workspaceId: string,
  projectId: string,
  wb: 'ic' | 'cy',
): Promise<{ models: ModelCapability[]; assets: VideoAsset[]; policies: VideoModelPolicy[] }> {
  const [models, assets] = await Promise.all([
    fetchVideoCreationModels(workspaceId, wb),
    fetchVideoAssets(workspaceId, projectId, wb),
  ])
  return { models, assets, policies: videoPoliciesOf(models) }
}

function useCatalogState(scopeKey: string): { state: CatalogState; support: CatalogSupport } {
  const [state, setState] = useState<CatalogState>(() => emptyCatalog(scopeKey))
  const scopeRef = useRef(scopeKey)
  scopeRef.current = scopeKey
  const activeRef = useRef(true)
  const reloadSequenceRef = useRef(0)
  const assetSequenceRef = useRef(0)
  const reloadAbortRef = useRef<AbortController | null>(null)
  const support = useMemo(
    () => ({ setState, scopeRef, activeRef, reloadSequenceRef, assetSequenceRef, reloadAbortRef }),
    [setState],
  )
  useEffect(() => {
    activeRef.current = true
    return () => invalidateCatalogRequests(support)
  }, [support])
  return { state, support }
}

function startCatalogReload(
  support: CatalogSupport,
  requestScope: string,
  controller: AbortController,
): number {
  const sequence = ++support.reloadSequenceRef.current
  support.reloadAbortRef.current?.abort()
  support.reloadAbortRef.current = controller
  support.setState((current) =>
    current.scopeKey === requestScope
      ? { ...current, loading: true, loadError: null }
      : emptyCatalog(requestScope),
  )
  return sequence
}

function catalogRequestIsCurrent(support: CatalogSupport, requestScope: string, sequence: number): boolean {
  return (
    support.activeRef.current &&
    sequence === support.reloadSequenceRef.current &&
    support.scopeRef.current === requestScope
  )
}

function applyLoadedCatalog(
  support: CatalogSupport,
  requestScope: string,
  loaded: Awaited<ReturnType<typeof loadCatalog>>,
): void {
  support.setState((current) => ({
    scopeKey: requestScope,
    models: loaded.models,
    assets: loaded.assets,
    draft: draftAfterReload(current.scopeKey === requestScope ? current.draft : null, loaded.policies),
    loading: false,
    loadError: null,
  }))
}

function reportCatalogFailure(support: CatalogSupport, requestScope: string, caught: unknown): void {
  const message = videoClientErrorOf(caught, '视频创作数据加载失败，请稍后重试').message
  support.setState((current) =>
    current.scopeKey === requestScope
      ? { ...current, loading: false, loadError: message }
      : { ...emptyCatalog(requestScope, false), loadError: message },
  )
}

function useCatalogReload(
  support: CatalogSupport,
  scopeKey: string,
  workspaceId: string,
  projectId: string,
  wb: 'ic' | 'cy',
) {
  const reload = useCallback(async () => {
    const requestScope = scopeKey
    const controller = new AbortController()
    const sequence = startCatalogReload(support, requestScope, controller)
    try {
      const loaded = await awaitWithSignal(loadCatalog(workspaceId, projectId, wb), controller.signal)
      throwIfAborted(controller.signal)
      if (!catalogRequestIsCurrent(support, requestScope, sequence)) return
      applyLoadedCatalog(support, requestScope, loaded)
    } catch (caught) {
      if (controller.signal.aborted || !catalogRequestIsCurrent(support, requestScope, sequence)) return
      reportCatalogFailure(support, requestScope, caught)
    }
  }, [projectId, scopeKey, support, wb, workspaceId])

  useEffect(() => {
    void reload()
  }, [reload])
  return reload
}

function useAssetReloader(
  support: CatalogSupport,
  scopeKey: string,
  workspaceId: string,
  projectId: string,
  wb: 'ic' | 'cy',
) {
  const reloadAssets = useCallback(async () => {
    const sequence = ++support.assetSequenceRef.current
    const requestScope = scopeKey
    try {
      const assets = await fetchVideoAssets(workspaceId, projectId, wb)
      if (
        !support.activeRef.current ||
        sequence !== support.assetSequenceRef.current ||
        support.scopeRef.current !== requestScope
      )
        return
      support.setState((current) => (current.scopeKey === requestScope ? { ...current, assets } : current))
    } catch {
      // 成功后刷新素材列表失败不影响已归档结果展示
    }
  }, [projectId, scopeKey, support, wb, workspaceId])
  return reloadAssets
}

export function useVideoCatalog(workspaceId: string, projectId: string, wb: 'ic' | 'cy'): VideoCatalog {
  const scopeKey = JSON.stringify([wb, workspaceId, projectId])
  const { state, support } = useCatalogState(scopeKey)
  const reload = useCatalogReload(support, scopeKey, workspaceId, projectId, wb)
  const reloadAssets = useAssetReloader(support, scopeKey, workspaceId, projectId, wb)
  const setDraft = useCallback<Dispatch<SetStateAction<VideoFormDraft | null>>>(
    (action) => {
      support.setState((current) => {
        const base =
          current.scopeKey === support.scopeRef.current ? current : emptyCatalog(support.scopeRef.current)
        const draft = typeof action === 'function' ? action(base.draft) : action
        return draft === base.draft ? base : { ...base, draft }
      })
    },
    [support],
  )
  const visible = state.scopeKey === scopeKey ? state : emptyCatalog(scopeKey)
  const { models, assets, draft, loading, loadError } = visible
  const policies = useMemo(() => videoPoliciesOf(models), [models])
  const selectedPolicy = useMemo(
    () => policies.find((policy) => policy.profile.profileKey === draft?.profileKey),
    [policies, draft?.profileKey],
  )
  const publicState = {
    loading,
    loadError,
    models,
    policies,
    selectedPolicy,
    assets,
    draft,
    reload,
  }
  return { models, assets, draft, policies, selectedPolicy, setDraft, reloadAssets, publicState }
}
