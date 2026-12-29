'use client'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { animationBasePath, fetchAnimationSnapshots } from '../../../../../../lib/animation-client.ts'
import type { AnimationSnapshotView } from '../../../../../../lib/animation-types.ts'
import { referenceVideoAssetsPath } from '../../../../../../lib/reference-proposal-client.ts'
import type { EditApprovalOptions } from '../../../../../../lib/edit-approval-types.ts'
import { requestEditorAssetReadUrl } from '../../../../../../lib/editor-client.ts'
type Inputs = { assetsBase: string; snapshots: AnimationSnapshotView[] | null }
const InputsContext = createContext<Inputs>({ assetsBase: '', snapshots: null })

export function SnapshotInputs({
  workspaceId,
  projectId,
  options,
  children,
}: {
  workspaceId: string
  projectId: string
  options: EditApprovalOptions | null
  children: ReactNode
}) {
  const [snapshots, setSnapshots] = useState<AnimationSnapshotView[] | null>(null)
  useEffect(() => {
    let cancelled = false
    void fetchAnimationSnapshots(animationBasePath(workspaceId, projectId)).then(
      (rows) => {
        if (!cancelled) setSnapshots(rows)
      },
      () => {
        if (!cancelled) setSnapshots([])
      },
    )
    return () => {
      cancelled = true
    }
  }, [workspaceId, projectId, options])
  const value = useMemo(
    () => ({ assetsBase: referenceVideoAssetsPath(workspaceId, projectId), snapshots }),
    [workspaceId, projectId, snapshots],
  )
  return <InputsContext.Provider value={value}>{children}</InputsContext.Provider>
}

export function useSnapshotInput(id: string, digest: string | undefined) {
  const { assetsBase, snapshots } = useContext(InputsContext)
  const snapshot = snapshots?.find((row) => row.snapshotId === id && row.snapshotDigest === digest)
  return { assetsBase, snapshot, loading: snapshots === null }
}

export type Preview = { url: string; title: string; aspectRatio: number }
export function usePreview(snapshotId: string, digest: string) {
  const { snapshot, assetsBase, loading } = useSnapshotInput(snapshotId, digest)
  const asset = snapshot?.input.asset
  const [image, setImage] = useState<{ url: string | null; source: typeof asset }>()
  useEffect(() => {
    if (!asset) return
    let cancelled = false
    async function loadImage(url: string) {
      const image = new Image()
      image.src = url
      await image.decode()
      return url
    }
    void requestEditorAssetReadUrl(assetsBase, asset.assetId, asset.versionId)
      .then(loadImage)
      .then(
        (url) => {
          if (!cancelled) setImage({ url, source: asset })
        },
        () => {
          if (!cancelled) setImage({ url: null, source: asset })
        },
      )
    return () => {
      cancelled = true
    }
  }, [assetsBase, asset])
  if (!loading && !asset) return false
  if (!image || image.source !== asset) return null
  return snapshot && image.url
    ? {
        url: image.url,
        title: snapshot.title,
        aspectRatio: snapshot.timeline.width / snapshot.timeline.height,
      }
    : false
}
