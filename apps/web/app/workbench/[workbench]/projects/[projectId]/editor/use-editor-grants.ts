'use client'

import { useEffect, useMemo, useState } from 'react'
import { requestEditorAssetReadUrl } from '../../../../../../lib/editor-client.ts'
import { editorAssetRefKey } from '../../../../../../lib/editor-model.ts'
import type { EditorRevisionDetail } from '../../../../../../lib/editor-types.ts'

type GrantRef = { key: string; assetId: string; versionId: string }

function grantRefsOf(detail: EditorRevisionDetail | null): GrantRef[] {
  if (!detail) return []
  const refs = new Map<string, GrantRef>()
  for (const replacement of detail.snapshot.replacements) {
    const { assetId, versionId } = replacement.asset
    const key = editorAssetRefKey(assetId, versionId)
    if (!refs.has(key)) refs.set(key, { key, assetId, versionId })
  }
  return [...refs.values()]
}

export function useEditorGrants(assetsBase: string, detail: EditorRevisionDetail | null) {
  const refs = useMemo(() => grantRefsOf(detail), [detail])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const missing = refs.filter((ref) => !(ref.key in urls))
    if (missing.length === 0) {
      setError(null)
      return
    }
    let cancelled = false
    setError(null)
    Promise.all(
      missing.map(async (ref) => ({
        key: ref.key,
        url: await requestEditorAssetReadUrl(assetsBase, ref.assetId, ref.versionId),
      })),
    )
      .then((entries) => {
        if (cancelled) return
        setUrls((current) => {
          const next = { ...current }
          for (const entry of entries) next[entry.key] = entry.url
          return next
        })
        setError(null)
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : '素材预览授权失败')
      })
    return () => {
      cancelled = true
    }
  }, [assetsBase, refs, urls])

  return {
    error,
    urlOf: (assetId: string, versionId: string) => urls[editorAssetRefKey(assetId, versionId)],
  }
}
