'use client'

import { useCallback, useState } from 'react'
import { isReadyPreview } from '../../../../../../lib/preview-model.ts'
import { usePreviewAssets } from './use-preview-assets.ts'
import { usePreviewCleanup } from './use-preview-cleanup.ts'
import { usePreviewLifecycle } from './use-preview-lifecycle.ts'
import { usePreviewMapping } from './use-preview-mapping.ts'

export function usePreviewWorkspace(
  base: string,
  canWrite: boolean,
  initialAssetId: string,
  initialVersionId: string,
) {
  const assets = usePreviewAssets(base, initialAssetId, initialVersionId)
  const [busy, setBusy] = useState(false)
  const mapping = usePreviewMapping(base, assets.assetId, assets.versionId, setBusy)
  const lifecycle = usePreviewLifecycle({
    base,
    canWrite,
    assetId: assets.assetId,
    versionId: assets.versionId,
    setBusy,
  })
  const cleanup = usePreviewCleanup({
    base,
    canWrite,
    assetId: assets.assetId,
    versionId: assets.versionId,
    setBusy,
    clearPreview: lifecycle.clearPreview,
    resetMapping: mapping.reset,
  })
  const handleSelect = useCallback(
    (nextId: string) => {
      assets.selectAsset(nextId)
      lifecycle.reset()
      mapping.reset()
      cleanup.reset()
    },
    [assets, lifecycle, mapping, cleanup],
  )
  return {
    ...assets,
    ...lifecycle,
    ...mapping,
    ...cleanup,
    busy,
    ready: isReadyPreview(lifecycle.preview),
    handleSelect,
  }
}
