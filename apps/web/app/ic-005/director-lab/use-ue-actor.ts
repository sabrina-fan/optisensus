'use client'
import { useState, useEffect, useMemo } from 'react'
import { loadActor } from './ue-loader.ts'
import { poseActor } from './ue-rig.ts'
import { UE_ACTOR } from './fixtures.ts'
import { assetFingerprint, errorMessage, type RuntimeAsset, type RuntimeTable } from './capture.ts'
import type { DirectorAsset } from './model.ts'
import type { Mesh } from './geometry.ts'

type ActorState = { key: string; scene?: Mesh['scene']; error?: string }
function bind(asset: DirectorAsset, state: ActorState): RuntimeAsset {
  const entry = { version: asset.version, fingerprint: assetFingerprint(asset), sha256: UE_ACTOR.sha256 }
  try {
    if (
      asset.sha256 !== UE_ACTOR.sha256 ||
      asset.bytes !== UE_ACTOR.bytes ||
      asset.mimeType !== UE_ACTOR.mimeType
    )
      throw new Error('人偶版本不匹配')
    if (state.error) throw new Error(state.error)
    if (!state.scene) return { ...entry, status: 'loading' }
    return {
      ...entry,
      status: 'ready',
      mesh: {
        actorSource: state.scene.uuid,
        scene: poseActor(state.scene, asset),
        vertices: [],
        triangles: [],
      },
    }
  } catch (err) {
    return { ...entry, status: 'error', error: errorMessage(err) }
  }
}
export function useUeActor(assets: DirectorAsset[], endpoint: string) {
  const [generation, setGeneration] = useState(0)
  const [state, setState] = useState<ActorState>({ key: '' })
  const needed = assets.some((a) => a.source === 'builtin' && a.kind === 'character')
  const key = endpoint + '#' + generation
  const retry = () => setGeneration((n) => n + 1)
  useEffect(() => {
    if (!needed) return
    let live = true
    void loadActor(endpoint).then(
      (mesh) => {
        if (live) setState({ key, scene: mesh.scene })
      },
      (err) => {
        if (live) setState({ key, error: errorMessage(err) })
      },
    )
    const resume = () => {
      if (document.visibilityState === 'visible') retry()
    }
    document.addEventListener('visibilitychange', resume)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', resume)
    }
  }, [endpoint, key, needed])
  const actors = useMemo(() => {
    const result: RuntimeTable = {}
    for (const asset of assets)
      if (asset.source === 'builtin' && asset.kind === 'character')
        result[asset.id] = bind(asset, state.key === key ? state : { key })
    return result
  }, [assets, key, state])
  return { actors, retry }
}
