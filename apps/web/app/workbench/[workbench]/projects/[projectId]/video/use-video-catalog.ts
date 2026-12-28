'use client'

import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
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

export function useVideoCatalog(workspaceId: string, projectId: string, wb: 'ic' | 'cy'): VideoCatalog {
  const [models, setModels] = useState<ModelCapability[]>([])
  const [assets, setAssets] = useState<VideoAsset[]>([])
  const [draft, setDraft] = useState<VideoFormDraft | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const policies = useMemo(() => videoPoliciesOf(models), [models])
  const selectedPolicy = useMemo(
    () => policies.find((policy) => policy.profile.profileKey === draft?.profileKey),
    [policies, draft?.profileKey],
  )
  const reloadAssets = useCallback(async () => {
    try {
      setAssets(await fetchVideoAssets(workspaceId, projectId, wb))
    } catch {
      // 成功后刷新素材列表失败不影响已归档结果展示
    }
  }, [workspaceId, projectId, wb])
  const reload = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const loaded = await loadCatalog(workspaceId, projectId, wb)
      setModels(loaded.models)
      setAssets(loaded.assets)
      setDraft((current) => draftAfterReload(current, loaded.policies))
    } catch (caught) {
      setLoadError(videoClientErrorOf(caught, '视频创作数据加载失败，请稍后重试').message)
    } finally {
      setLoading(false)
    }
  }, [workspaceId, projectId, wb])
  useEffect(() => {
    void reload()
  }, [reload])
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
