'use client'

import { useCallback, useState } from 'react'
import { mapPreviewTime } from '../../../../../../lib/preview-client.ts'
import type { PreviewMapping } from '../../../../../../lib/preview-model.ts'
import { mapFailureOf, type MapFailure } from './preview-error.ts'

export function usePreviewMapping(
  base: string,
  assetId: string,
  versionId: string,
  setBusy: (value: boolean) => void,
) {
  const [mapInput, setMapInput] = useState('1')
  const [mapping, setMapping] = useState<PreviewMapping | null>(null)
  const [mapFailure, setMapFailure] = useState<MapFailure | null>(null)

  const reset = useCallback(() => {
    setMapping(null)
    setMapFailure(null)
  }, [])

  const runMap = useCallback(() => {
    if (assetId === '' || versionId === '') return
    setBusy(true)
    setMapFailure(null)
    setMapping(null)
    mapPreviewTime(base, assetId, versionId, mapInput)
      .then((response) => setMapping(response.mapping))
      .catch((cause: unknown) => setMapFailure(mapFailureOf(cause)))
      .finally(() => setBusy(false))
  }, [base, assetId, versionId, mapInput, setBusy])

  return { mapInput, setMapInput, mapping, mapFailure, runMap, reset }
}
