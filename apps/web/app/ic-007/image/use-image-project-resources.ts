'use client'

import { useCallback, useEffect, useState } from 'react'
import { fetchImageCapabilities } from '../../../lib/image-creation-capabilities.ts'
import { fetchImageAssets } from '../../../lib/image-creation-client.ts'
import type { ImageCreationAsset } from '../../../lib/image-creation-types.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'

export function useImageProjectResources(workspaceId: string, projectId: string) {
  const [capabilities, setCapabilities] = useState<ModelCapability[]>([])
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(true)
  const [capabilitiesError, setCapabilitiesError] = useState('')
  const [assets, setAssets] = useState<ImageCreationAsset[]>([])
  const [assetsLoading, setAssetsLoading] = useState(false)
  const [assetsError, setAssetsError] = useState('')

  const reloadCapabilities = useCallback(async () => {
    setCapabilitiesLoading(true)
    setCapabilitiesError('')
    const result = await fetchImageCapabilities(workspaceId)
    if (result.ok) setCapabilities(result.value)
    else {
      setCapabilities([])
      setCapabilitiesError(result.error.message)
    }
    setCapabilitiesLoading(false)
  }, [workspaceId])

  const reloadAssets = useCallback(async () => {
    if (!projectId) {
      setAssets([])
      return
    }
    setAssetsLoading(true)
    setAssetsError('')
    const result = await fetchImageAssets(workspaceId, projectId)
    if (result.ok) setAssets(result.assets)
    else {
      setAssets([])
      setAssetsError(result.error.message)
    }
    setAssetsLoading(false)
  }, [workspaceId, projectId])

  useEffect(() => {
    void reloadCapabilities()
  }, [reloadCapabilities])

  useEffect(() => {
    void reloadAssets()
  }, [reloadAssets])

  const appendAsset = useCallback((asset: ImageCreationAsset) => {
    setAssets((current) => [asset, ...current.filter((item) => item.id !== asset.id)])
  }, [])

  return {
    capabilities,
    capabilitiesLoading,
    capabilitiesError,
    assets,
    assetsLoading,
    assetsError,
    reloadCapabilities,
    reloadAssets,
    appendAsset,
  }
}
