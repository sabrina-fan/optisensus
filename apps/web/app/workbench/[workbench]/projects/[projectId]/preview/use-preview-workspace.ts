'use client'

import { useState } from 'react'
import { isReadyPreview } from '../../../../../../lib/preview-model.ts'
import { usePreviewCleanup } from './use-preview-cleanup.ts'
import { usePreviewLifecycle } from './use-preview-lifecycle.ts'
import { usePreviewMapping } from './use-preview-mapping.ts'

export function usePreviewWorkspace(base: string, canWrite: boolean, assetId: string, versionId: string) {
  const [busy, setBusy] = useState(false)
  const mapping = usePreviewMapping(base, assetId, versionId, setBusy)
  const lifecycle = usePreviewLifecycle({
    base,
    canWrite,
    assetId,
    versionId,
    setBusy,
  })
  const cleanup = usePreviewCleanup({
    base,
    canWrite,
    assetId,
    versionId,
    setBusy,
    clearPreview: lifecycle.clearPreview,
    resetMapping: mapping.reset,
  })
  return {
    ...lifecycle,
    ...mapping,
    ...cleanup,
    busy,
    ready: isReadyPreview(lifecycle.preview),
  }
}
