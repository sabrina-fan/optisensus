'use client'

import { useCallback, useEffect, useState } from 'react'
import { fetchPreviewAssets } from '../../../../../../lib/preview-client.ts'
import type { PreviewAssetSummary } from '../../../../../../lib/preview-model.ts'

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

function firstSelection(
  assets: PreviewAssetSummary[],
  initialAssetId: string,
  initialVersionId: string,
): { assetId: string; versionId: string } {
  const initial = assets.find((asset) => asset.id === initialAssetId)
  if (initial?.currentVersion) {
    return { assetId: initial.id, versionId: initialVersionId || initial.currentVersion.versionId }
  }
  const first = assets.find((asset) => asset.currentVersion !== null)
  return first?.currentVersion
    ? { assetId: first.id, versionId: first.currentVersion.versionId }
    : { assetId: initialAssetId, versionId: initialVersionId }
}

function applyLoadedAssets(
  list: PreviewAssetSummary[],
  initialAssetId: string,
  initialVersionId: string,
  apply: (selection: { assetId: string; versionId: string }) => void,
  setAssets: (assets: PreviewAssetSummary[]) => void,
): void {
  setAssets(list)
  apply(firstSelection(list, initialAssetId, initialVersionId))
}

export function usePreviewAssets(
  base: string,
  initialAssetId: string,
  initialVersionId: string,
): {
  assets: PreviewAssetSummary[]
  assetId: string
  versionId: string
  loadError: string | null
  selectAsset: (assetId: string) => void
} {
  const [assets, setAssets] = useState<PreviewAssetSummary[]>([])
  const [selection, setSelection] = useState({ assetId: initialAssetId, versionId: initialVersionId })
  const [loadError, setLoadError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    fetchPreviewAssets(base)
      .then((list) => {
        if (!cancelled) applyLoadedAssets(list, initialAssetId, initialVersionId, setSelection, setAssets)
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(errorText(error, '素材列表加载失败'))
      })
    return () => {
      cancelled = true
    }
  }, [base, initialAssetId, initialVersionId])
  const selectAsset = useCallback(
    (nextId: string) => {
      const asset = assets.find((entry) => entry.id === nextId)
      setSelection({ assetId: nextId, versionId: asset?.currentVersion?.versionId ?? '' })
    },
    [assets],
  )
  return {
    assets,
    assetId: selection.assetId,
    versionId: selection.versionId,
    loadError,
    selectAsset,
  }
}
