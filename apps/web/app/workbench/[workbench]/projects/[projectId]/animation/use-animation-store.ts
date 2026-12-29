'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  animationErrorText,
  fetchAnimationRecipes,
  fetchAnimationSnapshotDetail,
  fetchAnimationSnapshots,
  fetchAnimationTemplates,
} from '../../../../../../lib/animation-client.ts'
import type {
  AnimationRecipeView,
  AnimationSnapshotDetail,
  AnimationSnapshotView,
  AnimationTemplateSummary,
} from '../../../../../../lib/animation-types.ts'
import { fetchPreviewAssets } from '../../../../../../lib/preview-client.ts'
import type { PreviewAssetSummary } from '../../../../../../lib/preview-model.ts'

type LoadedCollections = {
  recipes: AnimationRecipeView[]
  templates: AnimationTemplateSummary[]
  assets: PreviewAssetSummary[]
  snapshots: AnimationSnapshotView[]
}

export async function loadAnimationWorkspaceData(
  base: string,
  templatesBase: string,
  assetsBase: string,
): Promise<LoadedCollections> {
  const [recipes, templates, assets, snapshots] = await Promise.all([
    fetchAnimationRecipes(base),
    fetchAnimationTemplates(templatesBase),
    fetchPreviewAssets(assetsBase),
    fetchAnimationSnapshots(base),
  ])
  return { recipes, templates, assets, snapshots }
}

function useAnimationInitialLoad(
  base: string,
  templatesBase: string,
  assetsBase: string,
  onLoaded: (data: LoadedCollections) => void,
  onError: (message: string) => void,
): boolean {
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    loadAnimationWorkspaceData(base, templatesBase, assetsBase)
      .then((data) => {
        if (!cancelled) onLoaded(data)
      })
      .catch((cause: unknown) => {
        if (!cancelled) onError(animationErrorText(cause, '代码动画加载失败'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [base, templatesBase, assetsBase, onLoaded, onError])
  return loading
}

function useAnimationDetailLoader(base: string, onError: (message: string) => void) {
  const [detail, setDetail] = useState<AnimationSnapshotDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const requestRef = useRef(0)

  useEffect(
    () => () => {
      requestRef.current += 1
    },
    [],
  )

  const load = useCallback(
    async (snapshotId: string): Promise<boolean> => {
      const request = ++requestRef.current
      setDetailLoading(true)
      try {
        const next = await fetchAnimationSnapshotDetail(base, snapshotId)
        if (requestRef.current !== request) return false
        setDetail(next)
        setDetailLoading(false)
        return true
      } catch (cause) {
        if (requestRef.current !== request) return false
        setDetailLoading(false)
        onError(animationErrorText(cause, '动画快照详情加载失败'))
        return false
      }
    },
    [base, onError],
  )

  return { detail, setDetail, detailLoading, load }
}

export function useAnimationDocuments(base: string, templatesBase: string, assetsBase: string) {
  const [recipes, setRecipes] = useState<AnimationRecipeView[]>([])
  const [templates, setTemplates] = useState<AnimationTemplateSummary[]>([])
  const [assets, setAssets] = useState<PreviewAssetSummary[]>([])
  const [snapshots, setSnapshots] = useState<AnimationSnapshotView[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const { detail, setDetail, detailLoading, load } = useAnimationDetailLoader(base, setError)

  const onLoaded = useCallback(
    (data: LoadedCollections) => {
      setRecipes(data.recipes)
      setTemplates(data.templates)
      setAssets(data.assets)
      setSnapshots(data.snapshots)
      setLoadError(null)
      const newest = data.snapshots[data.snapshots.length - 1]
      if (!newest) return
      setSelectedId(newest.snapshotId)
      void load(newest.snapshotId)
    },
    [load],
  )

  const loading = useAnimationInitialLoad(base, templatesBase, assetsBase, onLoaded, setLoadError)

  return {
    recipes,
    setRecipes,
    templates,
    setTemplates,
    assets,
    setAssets,
    snapshots,
    setSnapshots,
    selectedId,
    setSelectedId,
    detail,
    setDetail,
    loading,
    detailLoading,
    busy,
    setBusy,
    error,
    setError,
    loadError,
    setLoadError,
    notice,
    setNotice,
    loadDetail: load,
  }
}

export type AnimationDocumentsController = ReturnType<typeof useAnimationDocuments>
