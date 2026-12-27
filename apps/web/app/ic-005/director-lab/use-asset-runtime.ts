'use client'

import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { assetFingerprint, errorMessage, type RuntimeAsset, type RuntimeTable } from './capture.ts'
import {
  Mesh as ThreeMesh,
  BufferGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  DoubleSide,
} from 'three'
import type { Mesh } from './geometry.ts'
import { mannequin, mannequinSpec } from './mannequin.ts'
import { fetchModel } from './model-loader.ts'
import type { DirectorAsset, DirectorProject } from './model.ts'

type RuntimeStore = {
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
    const loaded = await fetchModel(asset.sourceRef ?? '', asset.kind, {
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

function poseMesh(mesh: Mesh) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(mesh.vertices.flat(), 3))
  geometry.setIndex(mesh.triangles.flat())
  geometry.computeVertexNormals()
  return {
    ...mesh,
    scene: new ThreeMesh(geometry, new MeshStandardMaterial({ side: DoubleSide, color: '#39b8f0' })),
  }
}
function bindPose(asset: DirectorAsset, store: RuntimeStore) {
  if (asset.source === 'builtin' && asset.kind === 'character') {
    const pose = mannequinSpec(asset.sourceRef)
    if (pose) {
      store.put(asset.id, { ...baseEntry(asset), status: 'ready', mesh: poseMesh(mannequin(pose)) })
      return true
    }
  }
  return false
}
function syncAsset(asset: DirectorAsset, store: RuntimeStore): void {
  const fingerprint = assetFingerprint(asset)
  const existing = store.runtimeRef.current[asset.id]
  if (existing !== undefined && existing.fingerprint === fingerprint && existing.status !== 'loading') {
    return
  }
  if (bindPose(asset, store)) return
  if (asset.source === 'local') {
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

export function useAssetRuntime(project: DirectorProject): {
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

  useEffect(() => {
    const store: RuntimeStore = {
      runtimeRef,
      projectRef,
      activeLoads: activeLoads.current,
      put,
    }
    for (const asset of project.assets) syncAsset(asset, store)
  }, [project.assets])

  const markReady = (asset: DirectorAsset, mesh: Mesh, sha256: string): void => {
    activeLoads.current.delete(asset.id)
    put(asset.id, { ...baseEntry(asset), status: 'ready', mesh, sha256 })
  }

  return { runtime, markReady }
}
