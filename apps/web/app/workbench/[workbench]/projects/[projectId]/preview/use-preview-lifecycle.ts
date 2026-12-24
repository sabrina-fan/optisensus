'use client'

import { useCallback, useState } from 'react'
import { ensurePreviewProxy, releasePreviewLease } from '../../../../../../lib/preview-client.ts'
import type { PreviewView } from '../../../../../../lib/preview-model.ts'
import { previewErrorText } from './preview-error.ts'

function releaseMessageOf(released: boolean): string {
  return released ? '租约已释放，缓存可在过期后清理。' : '当前没有可释放的租约。'
}

export function usePreviewLifecycle(input: {
  base: string
  canWrite: boolean
  assetId: string
  versionId: string
  setBusy: (value: boolean) => void
}) {
  const { base, canWrite, assetId, versionId, setBusy } = input
  const [preview, setPreview] = useState<PreviewView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [leaseMessage, setLeaseMessage] = useState<string | null>(null)

  const clearPreview = useCallback(() => setPreview(null), [])
  const reset = useCallback(() => {
    setPreview(null)
    setError(null)
    setLeaseMessage(null)
  }, [])

  const runEnsure = useCallback(() => {
    if (!canWrite || assetId === '' || versionId === '') return
    setBusy(true)
    setError(null)
    ensurePreviewProxy(base, assetId, versionId)
      .then((response) => {
        setPreview(response.preview)
        setLeaseMessage(null)
      })
      .catch((cause: unknown) => {
        setPreview(null)
        setError(previewErrorText(cause, '预览代理生成失败'))
      })
      .finally(() => setBusy(false))
  }, [base, assetId, versionId, canWrite, setBusy])

  const runRelease = useCallback(() => {
    if (assetId === '' || versionId === '') return
    setBusy(true)
    releasePreviewLease(base, assetId, versionId, preview?.lease?.id)
      .then((released) => {
        setLeaseMessage(releaseMessageOf(released))
        setPreview((current) => (current ? { ...current, lease: null } : current))
      })
      .catch((cause: unknown) => setLeaseMessage(previewErrorText(cause, '释放预览租约失败')))
      .finally(() => setBusy(false))
  }, [base, assetId, versionId, preview?.lease?.id, setBusy])

  return { preview, error, leaseMessage, clearPreview, reset, runEnsure, runRelease }
}
