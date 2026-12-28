'use client'

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { assetFingerprint, errorMessage, type RuntimeAsset, type RuntimeTable } from './capture.ts'
import { useUeActor } from './use-ue-actor.ts'
import type { Mesh } from './geometry.ts'

import { primitiveMesh } from './primitives.ts'
import { loadProjectModel } from './library-model.ts'
import type { LabDocument } from './model.ts'
import type { PanoramaSourceContext } from './panorama-source.ts'
import { fetchModel } from './model-loader.ts'
import type { DirectorAsset, DirectorProject } from './model.ts'

type RuntimeStore = {
  document: LabDocument
  context: PanoramaSourceContext | undefined
  runtimeRef: MutableRefObject<RuntimeTable>
  projectRef: MutableRefObject<DirectorProject>
  activeLoads: Map<string, string>
  put: (assetId: string, entry: RuntimeAsset) => void
}

type FixtureOutcome = { ok: true; mesh: Mesh; sha256: string } | { ok: false; error: string }

function baseEntry(asset: DirectorAsset): Pick<RuntimeAsset, 'version' | 'fingerprint'> {
  return { version: asset.version, fingerprint: assetFingerprint(asset) }
}

function finishFixtureLoad(
  asset: DirectorAsset,
  fingerprint: string,
  store: RuntimeStore,
  outcome: FixtureOutcome,
): void {
  if (store.activeLoads.get(asset.id) !== fingerprint) return
  store.activeLoads.delete(asset.id)
  const current = store.projectRef.current.assets.find((entry) => entry.id === asset.id)
  if (!current || assetFingerprint(current) !== fingerprint) return
  if (outcome.ok) {
    store.put(asset.id, {
      ...baseEntry(asset),
      status: 'ready',
      mesh: outcome.mesh,
      sha256: outcome.sha256,
    })
  } else {
    store.put(asset.id, {
      ...baseEntry(asset),
      status: 'error',
      error: outcome.error,
      ...(asset.sha256 === undefined ? {} : { sha256: asset.sha256 }),
    })
  }
}

async function loadFixtureAsset(
  asset: DirectorAsset,
  fingerprint: string,
  store: RuntimeStore,
): Promise<void> {
  try {
    const loaded =
      asset.source === 'local' && store.context
        ? await loadProjectModel(asset, store.document, store.context)
        : await fetchModel(asset.sourceRef ?? '', asset.kind, {
            ...(asset.sha256 === undefined ? {} : { sha256: asset.sha256 }),
            ...(asset.bytes === undefined ? {} : { bytes: asset.bytes }),
          })
    finishFixtureLoad(asset, fingerprint, store, {
      ok: true,
      mesh: loaded.mesh,
      sha256: loaded.sha256,
    })
  } catch (error) {
    finishFixtureLoad(asset, fingerprint, store, { ok: false, error: errorMessage(error) })
  }
}

function isDeviceOnly(asset: DirectorAsset) {
  return asset.source === 'local' && !asset.sourceRef?.startsWith('project-model:')
}
function syncAsset(asset: DirectorAsset, store: RuntimeStore): void {
  const fingerprint = assetFingerprint(asset)
  const existing = store.runtimeRef.current[asset.id]
  if (existing !== undefined && existing.fingerprint === fingerprint && existing.status !== 'loading') {
    return
  }
  if (asset.source === 'builtin' && asset.kind === 'character') return
  const mesh = primitiveMesh(asset)
  if (mesh) {
    store.put(asset.id, { ...baseEntry(asset), status: 'ready', mesh })
    return
  }
  if (isDeviceOnly(asset)) {
    store.put(asset.id, {
      ...baseEntry(asset),
      status: 'missing',
      error: '本地模型只保存在当前设备，重开需重新导入',
      ...(asset.sha256 === undefined ? {} : { sha256: asset.sha256 }),
    })
    return
  }
  beginLoad(asset, fingerprint, store)
}
function beginLoad(asset: DirectorAsset, fingerprint: string, store: RuntimeStore) {
  if (!asset.sourceRef || !asset.sha256 || !asset.bytes) {
    store.put(asset.id, { ...baseEntry(asset), status: 'error', error: '模型来源不可用' })
    return
  }
  if (store.activeLoads.get(asset.id) === fingerprint) return
  store.activeLoads.set(asset.id, fingerprint)
  store.put(asset.id, {
    ...baseEntry(asset),
    status: 'loading',
    ...(asset.sha256 === undefined ? {} : { sha256: asset.sha256 }),
  })
  void loadFixtureAsset(asset, fingerprint, store)
}

export function useAssetRuntime(
  project: DirectorProject,
  endpoint: string,
  document: LabDocument,
  context?: PanoramaSourceContext,
): {
  retry: () => void
  runtime: RuntimeTable
  markReady: (asset: DirectorAsset, mesh: Mesh, sha256: string) => void
} {
  const [runtime, setRuntime] = useState<RuntimeTable>({})
  const runtimeRef = useRef<RuntimeTable>({})
  const projectRef = useRef(project)
  projectRef.current = project
  const activeLoads = useRef(new Map<string, string>())

  const put = (assetId: string, entry: RuntimeAsset): void => {
    const next = { ...runtimeRef.current, [assetId]: entry }
    runtimeRef.current = next
    setRuntime(next)
  }

  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const store: RuntimeStore = {
      runtimeRef,
      document,
      context,
      projectRef,
      activeLoads: activeLoads.current,
      put,
    }
    for (const asset of project.assets) syncAsset(asset, store)
  }, [project.assets, attempt, document, context])

  const markReady = (asset: DirectorAsset, mesh: Mesh, sha256: string): void => {
    activeLoads.current.delete(asset.id)
    put(asset.id, { ...baseEntry(asset), status: 'ready', mesh, sha256 })
  }

  const { actors, retry } = useUeActor(project.assets, endpoint)
  const combined = useMemo(() => ({ ...runtime, ...actors }), [runtime, actors])
  function retryLoads() {
    const snapshot = { ...runtimeRef.current }
    for (const asset of project.assets) {
      if (asset.source === 'local' && runtimeRef.current[asset.id]?.status === 'error')
        delete snapshot[asset.id]
    }
    runtimeRef.current = snapshot
    setAttempt((n) => n + 1)
    if (Object.values(actors).some((actor) => actor.status === 'error')) retry()
  }
  return { runtime: combined, markReady, retry: retryLoads }
}
