'use client'

import { useCallback, useState } from 'react'
import { cleanupPreviewProxy } from '../../../../../../lib/preview-client.ts'
import type { PreviewCleanup } from '../../../../../../lib/preview-model.ts'
import { previewErrorText } from './preview-error.ts'

export function usePreviewCleanup(input: {
  base: string
  canWrite: boolean
  assetId: string
  versionId: string
  setBusy: (value: boolean) => void
  clearPreview: () => void
  resetMapping: () => void
}) {
  const { base, canWrite, assetId, versionId, setBusy, clearPreview, resetMapping } = input
  const [cleanup, setCleanup] = useState<PreviewCleanup | null>(null)
  const [cleanupError, setCleanupError] = useState<string | null>(null)

  const reset = useCallback(() => {
    setCleanup(null)
    setCleanupError(null)
  }, [])

  const runCleanup = useCallback(() => {
    if (!canWrite || assetId === '' || versionId === '') return
    setBusy(true)
    setCleanupError(null)
    cleanupPreviewProxy(base, assetId, versionId)
      .then((result) => {
        setCleanup(result)
        if (result.outcome === 'removed') {
          clearPreview()
          resetMapping()
        }
      })
      .catch((cause: unknown) => setCleanupError(previewErrorText(cause, '清理预览代理失败')))
      .finally(() => setBusy(false))
  }, [base, assetId, versionId, canWrite, setBusy, clearPreview, resetMapping])

  return { cleanup, cleanupError, reset, runCleanup }
}
